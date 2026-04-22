from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from django.core.management.base import BaseCommand
from django.db import transaction as db_transaction
from django.utils import timezone

from accounts.models import User
from tournaments.models import Transaction


@dataclass(slots=True)
class LegacyTopupRow:
    tx_id: str
    user_id: str
    original_amount: int
    corrected_amount: int
    delta: int
    is_success: bool


def _as_int(value: object, fallback: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return fallback


class Command(BaseCommand):
    help = (
        "Repair legacy wallet top-up transactions that were stored in rupees instead of paise "
        "and reconcile affected user wallet balances."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Apply the repair. Without this flag, command runs in dry-run mode.",
        )

    def handle(self, *args, **options):
        apply_changes: bool = bool(options.get("apply"))
        candidates = self._collect_candidates()
        success_rows = [row for row in candidates if row.is_success]
        total_delta_success = sum(row.delta for row in success_rows)

        self.stdout.write(self.style.WARNING("Wallet top-up unit repair scan"))
        self.stdout.write(f"- Candidate legacy transactions: {len(candidates)}")
        self.stdout.write(f"- Successful transactions affected: {len(success_rows)}")
        self.stdout.write(f"- Total wallet correction delta (paise): {total_delta_success}")
        self.stdout.write(f"- Total wallet correction delta (rupees): ₹{total_delta_success / 100:.2f}")

        if not apply_changes:
            self.stdout.write(self.style.WARNING("Dry run only. Re-run with --apply to execute repair."))
            return

        tx_ids = [row.tx_id for row in candidates]
        if not tx_ids:
            self.stdout.write(self.style.SUCCESS("No legacy records found. Nothing to repair."))
            return

        repaired_txs, repaired_users, wallet_delta = self._apply_repair(tx_ids)
        self.stdout.write(self.style.SUCCESS("Wallet top-up unit repair completed"))
        self.stdout.write(f"- Transactions repaired: {repaired_txs}")
        self.stdout.write(f"- Users rebalanced: {repaired_users}")
        self.stdout.write(f"- Net wallet delta applied (paise): {wallet_delta}")
        self.stdout.write(f"- Net wallet delta applied (rupees): ₹{wallet_delta / 100:.2f}")

    def _collect_candidates(self) -> list[LegacyTopupRow]:
        rows: list[LegacyTopupRow] = []
        queryset = (
            Transaction.objects.filter(type=Transaction.Type.DEPOSIT)
            .order_by("created_at")
            .only("id", "user_id", "status", "amount", "metadata")
        )
        for tx in queryset.iterator():
            metadata = tx.metadata if isinstance(tx.metadata, dict) else {}
            if str(metadata.get("purpose") or "") != "wallet_topup":
                continue
            if metadata.get("base_amount_paise") is not None:
                continue
            if metadata.get("unit_repair_wallet_topup_v1"):
                continue

            original = int(tx.amount or 0)
            if original <= 0:
                continue

            corrected = original * 100
            rows.append(
                LegacyTopupRow(
                    tx_id=str(tx.id),
                    user_id=str(tx.user_id),
                    original_amount=original,
                    corrected_amount=corrected,
                    delta=corrected - original,
                    is_success=tx.status == Transaction.Status.SUCCESS,
                )
            )
        return rows

    def _apply_repair(self, tx_ids: list[str]) -> tuple[int, int, int]:
        repaired_txs = 0
        wallet_delta = 0
        user_deltas: dict[str, int] = defaultdict(int)
        repaired_at = timezone.now().isoformat()

        with db_transaction.atomic():
            transactions = (
                Transaction.objects.select_for_update()
                .filter(id__in=tx_ids, type=Transaction.Type.DEPOSIT)
                .order_by("created_at")
            )
            for tx in transactions:
                metadata = tx.metadata if isinstance(tx.metadata, dict) else {}
                if str(metadata.get("purpose") or "") != "wallet_topup":
                    continue
                if metadata.get("base_amount_paise") is not None:
                    continue
                if metadata.get("unit_repair_wallet_topup_v1"):
                    continue

                original = int(tx.amount or 0)
                if original <= 0:
                    continue

                base_rupees = _as_int(metadata.get("base_amount"), original)
                fee_rupees = _as_int(metadata.get("fee_amount"), 0)
                total_rupees = _as_int(metadata.get("total_amount"), base_rupees + fee_rupees)
                corrected = original * 100
                delta = corrected - original

                metadata["base_amount_paise"] = base_rupees * 100
                metadata["fee_amount_paise"] = fee_rupees * 100
                metadata["total_amount_paise"] = total_rupees * 100
                metadata["unit_repair_wallet_topup_v1"] = {
                    "ran_at": repaired_at,
                    "previous_amount": original,
                    "corrected_amount": corrected,
                    "delta": delta,
                }

                tx.amount = corrected
                tx.metadata = metadata
                tx.save(update_fields=["amount", "metadata"])
                repaired_txs += 1

                if tx.status == Transaction.Status.SUCCESS and delta != 0:
                    user_deltas[str(tx.user_id)] += delta
                    wallet_delta += delta

            if user_deltas:
                users = User.objects.select_for_update().filter(id__in=list(user_deltas.keys()))
                for user in users:
                    delta = int(user_deltas.get(str(user.id), 0))
                    if delta == 0:
                        continue
                    user.deposit_balance = int(user.deposit_balance or 0) + delta
                    user.wallet_balance = int(user.deposit_balance or 0) + int(user.winning_balance or 0)
                    user.save(update_fields=["deposit_balance", "wallet_balance", "updated_at"])

        return repaired_txs, len(user_deltas), wallet_delta

