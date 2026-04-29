from __future__ import annotations

import logging

from django.db import transaction as db_transaction
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.wallets import WalletError, credit_wallet, debit_wallet
from config.observability import incr_counter, mark_webhook_seen, observe_event
from payments.invoicing import generate_and_send_invoice_for_transaction
from tournaments.models import Transaction, WithdrawalAuditLog, WithdrawalRequest

from .services import get_cashfree_payout_service, get_cashfree_service

logger = logging.getLogger(__name__)


class CashfreeWebhookView(APIView):
    """Handles Payment Gateway webhooks (payment.success, payment.failed)."""

    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        service = get_cashfree_service()
        signature = request.headers.get("x-webhook-signature") or request.headers.get("X-Webhook-Signature", "")
        timestamp = request.headers.get("x-webhook-timestamp") or request.headers.get("X-Webhook-Timestamp", "")
        raw_body = request.body or b""

        if not service.verify_webhook_signature(body=raw_body, signature=signature, timestamp=timestamp):
            incr_counter("cashfree_webhook_invalid_signature_total", 1)
            return Response({"detail": "Invalid Cashfree webhook signature."}, status=status.HTTP_401_UNAUTHORIZED)

        event_type = str(request.data.get("type") or "").strip()
        data = request.data.get("data") or {}
        order = (data.get("order") or {}) if isinstance(data, dict) else {}
        payment = (data.get("payment") or {}) if isinstance(data, dict) else {}

        order_id = str(order.get("order_id") or "").strip()
        cf_payment_id = str(payment.get("cf_payment_id") or "").strip()
        payment_status = str(payment.get("payment_status") or "").strip().upper()
        failure_reason = str(
            payment.get("error_details", {}).get("error_description")
            if isinstance(payment.get("error_details"), dict)
            else (payment.get("payment_message") or "")
        ).strip()

        if not order_id:
            return Response({"ok": True, "ignored": True})

        dedupe_key = f"{order_id}:{cf_payment_id or '-'}:{event_type or payment_status or '-'}"
        if mark_webhook_seen("cashfree_payment", dedupe_key):
            observe_event(
                "duplicate_webhook",
                provider="cashfree_payment",
                dedupe_key=dedupe_key,
                payment_order_id=order_id,
                transaction_id=None,
            )
            return Response({"ok": True, "duplicate": True})

        processed_tx_id: str | None = None
        tx_status: str | None = None
        wallet_before: int | None = None
        wallet_after: int | None = None
        with db_transaction.atomic():
            tx = (
                Transaction.objects.select_for_update()
                .filter(status=Transaction.Status.PENDING)
                .filter(metadata__contains={"cashfree_order_id": order_id})
                .order_by("-created_at")
                .first()
            )

            if tx is None:
                return Response({"ok": True, "ignored": True})

            metadata = dict(tx.metadata or {})
            if cf_payment_id:
                metadata["cf_payment_id"] = cf_payment_id
                tx.external_reference = cf_payment_id
            metadata["cashfree_order_id"] = order_id
            metadata["payment_method"] = str(metadata.get("payment_method") or "cashfree")
            metadata["webhook_event"] = event_type
            if payment_status:
                metadata["cashfree_payment_status"] = payment_status

            is_success = event_type == "PAYMENT_SUCCESS_WEBHOOK" or payment_status == "SUCCESS"
            is_failed = event_type in {"PAYMENT_FAILED_WEBHOOK", "PAYMENT_USER_DROPPED_WEBHOOK"} or payment_status in {
                "FAILED",
                "USER_DROPPED",
                "CANCELLED",
            }

            if is_success:
                tx.status = Transaction.Status.SUCCESS
                if tx.type == Transaction.Type.DEPOSIT:
                    try:
                        delta = credit_wallet(tx.user, amount=int(tx.amount), bucket="deposit")
                    except WalletError:
                        return Response(
                            {"ok": False, "detail": "Unable to credit wallet."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    metadata["wallet_before"] = delta.total_before
                    metadata["wallet_after"] = delta.total_after
                    wallet_before = int(delta.total_before)
                    wallet_after = int(delta.total_after)
                    metadata["deposit_before"] = delta.bucket_before
                    metadata["deposit_after"] = delta.bucket_after
                    metadata["base_amount"] = int(metadata.get("base_amount") or tx.amount)
                    metadata["fee_amount"] = int(metadata.get("fee_amount") or 0)
                    metadata["total_amount"] = int(metadata.get("total_amount") or tx.amount)
                    metadata["fee_percent"] = str(metadata.get("fee_percent") or "18")
            elif is_failed:
                tx.status = Transaction.Status.FAILED
                incr_counter("failed_payments_total", 1)
                if failure_reason:
                    metadata["failure_reason"] = failure_reason
            else:
                return Response({"ok": True, "ignored": True})

            tx.metadata = metadata
            tx.save(update_fields=["status", "external_reference", "metadata"])
            processed_tx_id = str(tx.id)
            tx_status = str(tx.status)

        if processed_tx_id and is_success:
            try:
                generate_and_send_invoice_for_transaction(processed_tx_id)
            except Exception as exc:  # noqa: BLE001
                logger.exception("Invoice generation failed for payment tx=%s: %s", processed_tx_id, exc)

        observe_event(
            "payment_webhook_processed",
            provider="cashfree",
            event_type=event_type,
            payment_order_id=order_id,
            transaction_id=processed_tx_id,
            status=tx_status,
            cf_payment_id=cf_payment_id or None,
            payment_status=payment_status or None,
            failure_reason=failure_reason or None,
            wallet_before=wallet_before,
            wallet_after=wallet_after,
        )

        return Response({"ok": True})


class CashfreePayoutWebhookView(APIView):
    """Handles Cashfree Payouts transfer status webhooks."""

    permission_classes = [permissions.AllowAny]
    authentication_classes: list = []

    def post(self, request):
        service = get_cashfree_payout_service()
        signature = request.headers.get("x-webhook-signature") or request.headers.get("X-Webhook-Signature", "")
        timestamp = request.headers.get("x-webhook-timestamp") or request.headers.get("X-Webhook-Timestamp", "")
        raw_body = request.body or b""

        if not service.verify_webhook_signature(body=raw_body, signature=signature, timestamp=timestamp):
            incr_counter("cashfree_payout_webhook_invalid_signature_total", 1)
            return Response({"detail": "Invalid Cashfree payout webhook signature."}, status=status.HTTP_401_UNAUTHORIZED)

        event_type = str(request.data.get("type") or "").strip()
        data = request.data.get("data") or {}
        transfer = (data.get("transfer") or {}) if isinstance(data, dict) else data if isinstance(data, dict) else {}

        transfer_id = str(transfer.get("transfer_id") or "").strip()
        transfer_status = str(transfer.get("status") or "").strip().upper()
        transfer_utr = str(transfer.get("transfer_utr") or "").strip()
        status_description = str(transfer.get("status_description") or "").strip()

        if not transfer_id:
            return Response({"ok": True, "ignored": True})

        dedupe_key = f"{transfer_id}:{event_type or transfer_status or '-'}"
        if mark_webhook_seen("cashfree_payout", dedupe_key):
            observe_event(
                "duplicate_webhook",
                provider="cashfree_payout",
                dedupe_key=dedupe_key,
                payout_transfer_id=transfer_id,
            )
            return Response({"ok": True, "duplicate": True})

        withdrawal_id: str | None = None
        final_status: str | None = None
        with db_transaction.atomic():
            withdrawal = (
                WithdrawalRequest.objects.select_for_update()
                .filter(metadata__contains={"cashfree_transfer_id": transfer_id})
                .first()
            )
            if withdrawal is None:
                return Response({"ok": True, "ignored": True})
            withdrawal_id = str(withdrawal.id)

            metadata = dict(withdrawal.metadata or {})
            metadata["cashfree_transfer_status"] = transfer_status
            metadata["cashfree_webhook_event"] = event_type
            if status_description:
                metadata["cashfree_transfer_status_description"] = status_description
            if transfer_utr:
                metadata["cashfree_transfer_utr"] = transfer_utr
                withdrawal.payout_reference = transfer_utr

            from_status = withdrawal.status
            final_success = transfer_status in {"SUCCESS", "COMPLETED"}
            final_failed = transfer_status in {"FAILED", "REJECTED", "REVERSED"}

            if final_success and withdrawal.status == WithdrawalRequest.Status.PENDING:
                withdrawal.status = WithdrawalRequest.Status.APPROVED
                withdrawal.processed_at = timezone.now()
            elif final_failed:
                incr_counter("failed_payouts_total", 1)
                if withdrawal.status != WithdrawalRequest.Status.REJECTED:
                    try:
                        credit_wallet(withdrawal.user, amount=int(withdrawal.amount), bucket="winning")
                    except WalletError:
                        pass
                    metadata["failure_reason"] = status_description or f"Transfer {transfer_status.lower()}"
                    withdrawal.status = WithdrawalRequest.Status.REJECTED
                    withdrawal.processed_at = timezone.now()

            withdrawal.metadata = metadata
            withdrawal.save(update_fields=["status", "payout_reference", "metadata", "processed_at"])
            final_status = str(withdrawal.status)

            if withdrawal.status != from_status:
                WithdrawalAuditLog.objects.create(
                    withdrawal=withdrawal,
                    actor=None,
                    from_status=from_status,
                    to_status=withdrawal.status,
                    note=f"Cashfree payout webhook: {event_type} ({transfer_status})",
                )

        observe_event(
            "payout_webhook_processed",
            provider="cashfree",
            event_type=event_type,
            payout_transfer_id=transfer_id,
            withdrawal_id=withdrawal_id,
            status=final_status,
            transfer_status=transfer_status or None,
            transfer_utr=transfer_utr or None,
            failure_reason=status_description or None,
        )

        return Response({"ok": True})
