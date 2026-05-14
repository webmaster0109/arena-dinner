from __future__ import annotations

import json
import logging
from decimal import Decimal

from asgiref.sync import sync_to_async
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from rest_framework import serializers
from accounts.authentication import CookieJWTAuthentication

from config.async_db import async_db_enabled, fetchrow
from payments.invoicing import calculate_payment_pricing
from payments.services import CashfreeServiceError, get_cashfree_service
from tournaments.models import Transaction

from .models import PlatformSetting
from .models import PromoCode
from .promotions import build_promo_application_for_campaigns
from .views import (
    _cashfree_url_bundle,
    _normalize_indian_phone,
    _promo_payload,
    _tx_metadata,
)

logger = logging.getLogger(__name__)


class AsyncEndpointError(Exception):
    def __init__(self, payload: dict, status_code: int):
        super().__init__(str(payload))
        self.payload = payload
        self.status_code = status_code


def _json_value(value):
    if isinstance(value, Decimal):
        return float(value)
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def _public_site_settings_payload(setting: PlatformSetting) -> dict:
    return {
        "website_name": setting.website_name,
        "website_logo": setting.website_logo,
        "favicon_icon": setting.favicon_icon,
        "support_email": setting.support_email,
        "maintenance_mode": setting.maintenance_mode,
        "facebook_auth_enabled": setting.facebook_auth_enabled,
        "discord_auth_enabled": setting.discord_auth_enabled,
        "gst_enabled": setting.gst_enabled,
        "gst_percentage": float(setting.gst_percentage),
        "kyc_enabled": setting.kyc_enabled,
        "withdrawal_admin_upi": setting.withdrawal_admin_upi,
        "withdrawal_otp_verification_enabled": setting.withdrawal_otp_verification_enabled,
        "updated_at": setting.updated_at.isoformat() if setting.updated_at else None,
    }


def _default_public_site_settings_payload() -> dict:
    return {
        "website_name": "ArenaDinner",
        "website_logo": None,
        "favicon_icon": None,
        "support_email": None,
        "maintenance_mode": False,
        "facebook_auth_enabled": False,
        "discord_auth_enabled": False,
        "gst_enabled": False,
        "gst_percentage": 18.0,
        "kyc_enabled": False,
        "withdrawal_admin_upi": None,
        "withdrawal_otp_verification_enabled": False,
        "updated_at": None,
    }


async def async_site_settings_view(_request):
    """
    Async hot-path read used by the public frontend boot flow.

    The primary path uses asyncpg so ASGI workers are not blocked by a small
    but frequent settings read. The fallback keeps local/dev environments that
    are missing asyncpg or PostgreSQL working through the existing ORM model.
    """
    if not async_db_enabled():
        setting = await sync_to_async(PlatformSetting.singleton, thread_sensitive=True)()
        return JsonResponse(_public_site_settings_payload(setting))

    try:
        row = await fetchrow(
            """
            SELECT
                website_name,
                website_logo,
                favicon_icon,
                support_email,
                maintenance_mode,
                facebook_auth_enabled,
                discord_auth_enabled,
                gst_enabled,
                gst_percentage,
                kyc_enabled,
                withdrawal_admin_upi,
                withdrawal_otp_verification_enabled,
                updated_at
            FROM dashboards_platformsetting
            WHERE id = 1
            """
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Async site settings read failed; falling back to ORM: %s", exc)
        setting = await sync_to_async(PlatformSetting.singleton, thread_sensitive=True)()
        return JsonResponse(_public_site_settings_payload(setting))

    if row is None:
        return JsonResponse(_default_public_site_settings_payload())

    return JsonResponse({key: _json_value(row[key]) for key in row.keys()})


def _parse_json_body(request) -> dict:
    if not request.body:
        return {}
    try:
        payload = json.loads(request.body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise AsyncEndpointError({"detail": "Invalid JSON body."}, 400) from exc
    if not isinstance(payload, dict):
        raise AsyncEndpointError({"detail": "JSON body must be an object."}, 400)
    return payload


def _authenticate_request(request):
    result = CookieJWTAuthentication().authenticate(request)
    if result is None:
        raise AsyncEndpointError({"detail": "Authentication credentials were not provided."}, 401)
    return result[0]


def _prepare_wallet_topup_order(user, amount_raw, promo_code=None):
    try:
        amount = int(amount_raw)
    except (TypeError, ValueError) as exc:
        raise AsyncEndpointError({"detail": "amount must be an integer."}, 400) from exc

    if amount <= 0:
        raise AsyncEndpointError({"detail": "amount must be greater than 0."}, 400)
    if amount > 100000:
        raise AsyncEndpointError({"detail": "amount exceeds max top-up limit (₹100000)."}, 400)

    amount_paise = amount * 100
    try:
        promo_application = build_promo_application_for_campaigns(
            user=user,
            code=promo_code,
            campaign_types={
                PromoCode.CampaignType.WALLET_TOPUP,
                PromoCode.CampaignType.FIRST_TOPUP_BONUS,
                PromoCode.CampaignType.SEASONAL,
            },
            original_amount=amount,
            amount_unit="rupees",
        )
    except serializers.ValidationError as exc:
        raise AsyncEndpointError({"detail": str(exc.detail)}, 400) from exc
    pricing = calculate_payment_pricing(max(0, amount - promo_application.discount_amount))
    if pricing.total_amount <= 0:
        raise AsyncEndpointError({"detail": "Wallet top-up promo cannot reduce payable amount to zero."}, 400)
    service = get_cashfree_service()
    if not service.is_configured:
        raise AsyncEndpointError({"detail": "Cashfree is not configured on server."}, 503)

    tx = Transaction.objects.create(
        user=user,
        type=Transaction.Type.DEPOSIT,
        status=Transaction.Status.PENDING,
        amount=amount_paise,
        description="Wallet top-up initiated",
        metadata={
            "payment_method": "cashfree",
            "purpose": "wallet_topup",
            **promo_application.metadata(amount_unit="rupees"),
            "base_amount": pricing.base_amount,
            "original_topup_amount": amount,
            "credited_amount_paise": amount_paise,
            "base_amount_paise": amount_paise,
            "fee_percent": str(pricing.fee_percent),
            "fee_amount": pricing.fee_amount,
            "fee_amount_paise": pricing.fee_amount * 100,
            "total_amount": pricing.total_amount,
            "total_amount_paise": pricing.total_amount * 100,
            "currency": "INR",
        },
    )

    notify_url, return_url = _cashfree_url_bundle("/wallet?payment=return")
    customer_phone = _normalize_indian_phone(user.phone_number)
    if not customer_phone and user.role not in {user.Role.PLAYER, user.Role.CAPTAIN}:
        customer_phone = "9999999999"

    platform_name = PlatformSetting.singleton().website_name or "ArenaDinner"
    return {
        "tx": tx,
        "pricing": pricing,
        "service": service,
        "notify_url": notify_url,
        "return_url": return_url,
        "customer_phone": customer_phone,
        "platform_name": platform_name,
        "promo_application": promo_application,
    }


def _mark_wallet_topup_failed(tx_id: str, reason: str) -> None:
    tx = Transaction.objects.filter(id=tx_id, status=Transaction.Status.PENDING).first()
    if tx is None:
        return
    tx.status = Transaction.Status.FAILED
    tx.metadata = _tx_metadata(tx.metadata, {"failure_reason": reason})
    tx.save(update_fields=["status", "metadata"])


def _finalize_wallet_topup_order(tx_id: str, order) -> None:
    tx = Transaction.objects.get(id=tx_id)
    tx.external_reference = order.order_id
    tx.metadata = _tx_metadata(
        tx.metadata,
        {
            "cashfree_order_id": order.order_id,
            "cf_order_id": order.cf_order_id,
            "payment_session_id": order.payment_session_id,
            "currency": order.order_currency,
            "order_amount": order.order_amount,
            "order_status": order.order_status,
        },
    )
    tx.save(update_fields=["external_reference", "metadata"])


@csrf_exempt
async def async_wallet_topup_create_order_view(request):
    if request.method != "POST":
        return JsonResponse({"detail": "Method not allowed."}, status=405)

    try:
        body = _parse_json_body(request)
        user = await sync_to_async(_authenticate_request, thread_sensitive=True)(request)
        context = await sync_to_async(_prepare_wallet_topup_order, thread_sensitive=True)(
            user,
            body.get("amount"),
            body.get("promo_code"),
        )
    except AsyncEndpointError as exc:
        return JsonResponse(exc.payload, status=exc.status_code)

    tx = context["tx"]
    pricing = context["pricing"]
    promo_application = context["promo_application"]
    service = context["service"]

    try:
        order = await service.async_create_order(
            amount_rupees=pricing.total_amount,
            receipt=f"wallet_{str(tx.id).replace('-', '')[:28]}",
            customer_id=str(user.id).replace("-", "")[:40],
            customer_name=user.display_name or user.username or "Player",
            customer_email=user.email or "no-reply@arenadinner.com",
            customer_phone=context["customer_phone"],
            notify_url=context["notify_url"],
            return_url=context["return_url"],
            order_note="Wallet top-up",
            notes={
                "transaction_id": str(tx.id),
                "user_id": str(user.id),
                "purpose": "wallet_topup",
            },
        )
    except CashfreeServiceError as exc:
        await sync_to_async(_mark_wallet_topup_failed, thread_sensitive=True)(str(tx.id), str(exc))
        return JsonResponse({"detail": str(exc)}, status=502)

    await sync_to_async(_finalize_wallet_topup_order, thread_sensitive=True)(str(tx.id), order)

    return JsonResponse(
        {
            "transaction_id": str(tx.id),
            "order_id": order.order_id,
            "cf_order_id": order.cf_order_id,
            "payment_session_id": order.payment_session_id,
            "amount": order.order_amount,
            "currency": order.order_currency,
            "name": context["platform_name"],
            "description": (
                f"Wallet top-up (promo {promo_application.code}, incl. {pricing.fee_percent}% GST/service fee)"
                if promo_application.promo and pricing.fee_amount > 0
                else f"Wallet top-up (promo {promo_application.code})"
                if promo_application.promo
                else f"Wallet top-up (incl. {pricing.fee_percent}% GST/service fee)"
                if pricing.fee_amount > 0
                else "Wallet top-up"
            ),
            "prefill": {
                "name": user.display_name or user.username,
                "email": user.email,
                "contact": user.phone_number or "",
            },
            "base_amount": pricing.base_amount,
            "fee_percent": float(pricing.fee_percent),
            "fee_amount": pricing.fee_amount,
            "total_amount": pricing.total_amount,
            "promo": _promo_payload(promo_application),
        },
        status=201,
    )
