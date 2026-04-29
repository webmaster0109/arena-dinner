from __future__ import annotations

from dataclasses import dataclass

from django.db import IntegrityError, transaction

from accounts.models import User, WalletLedger
from config.observability import incr_counter, observe_event, record_wallet_mismatch


class WalletError(ValueError):
    pass


@dataclass(slots=True)
class WalletDelta:
    bucket: str
    bucket_before: int
    bucket_after: int
    total_before: int
    total_after: int


def safe_int(value) -> int:
    return int(value or 0)


def _ledger_to_delta(entry: WalletLedger) -> WalletDelta:
    return WalletDelta(
        bucket=entry.bucket,
        bucket_before=entry.bucket_balance_before,
        bucket_after=entry.bucket_balance_after,
        total_before=entry.wallet_balance_before,
        total_after=entry.wallet_balance_after,
    )


def _validate_bucket(bucket: str) -> str:
    normalized = str(bucket or "").strip().lower()
    if normalized not in {WalletLedger.Bucket.DEPOSIT, WalletLedger.Bucket.WINNING}:
        raise WalletError("Invalid wallet bucket.")
    return normalized


def _emit_wallet_observation(
    *,
    direction: str,
    user_id,
    bucket: str,
    amount: int,
    bucket_before: int,
    bucket_after: int,
    total_before: int,
    total_after: int,
    idempotency_key: str | None,
    source_model: str | None,
    source_id: str | None,
    external_reference: str | None,
) -> None:
    expected_bucket_delta = amount if direction == WalletLedger.Direction.CREDIT else -amount
    expected_total_delta = expected_bucket_delta
    actual_bucket_delta = int(bucket_after) - int(bucket_before)
    actual_total_delta = int(total_after) - int(total_before)

    if actual_bucket_delta != expected_bucket_delta or actual_total_delta != expected_total_delta:
        record_wallet_mismatch(
            user_id=str(user_id),
            bucket=bucket,
            direction=direction,
            amount=int(amount),
            bucket_before=int(bucket_before),
            bucket_after=int(bucket_after),
            wallet_before=int(total_before),
            wallet_after=int(total_after),
            expected_bucket_delta=int(expected_bucket_delta),
            actual_bucket_delta=int(actual_bucket_delta),
            expected_total_delta=int(expected_total_delta),
            actual_total_delta=int(actual_total_delta),
            idempotency_key=idempotency_key,
            source_model=source_model,
            source_id=source_id,
            external_reference=external_reference,
        )

    counter_name = "wallet_credits_total" if direction == WalletLedger.Direction.CREDIT else "wallet_debits_total"
    incr_counter(counter_name, 1)
    observe_event(
        "wallet_mutation",
        user_id=str(user_id),
        direction=direction,
        bucket=bucket,
        amount=int(amount),
        wallet_before=int(total_before),
        wallet_after=int(total_after),
        bucket_before=int(bucket_before),
        bucket_after=int(bucket_after),
        idempotency_key=idempotency_key,
        source_model=source_model,
        source_id=source_id,
        external_reference=external_reference,
    )


@transaction.atomic
def credit_wallet(
    *,
    user_id,
    amount: int,
    bucket: str,
    idempotency_key: str | None = None,
    external_reference: str | None = None,
    source_model: str | None = None,
    source_id: str | None = None,
    metadata: dict | None = None,
) -> WalletDelta:
    if amount <= 0:
        raise WalletError("Amount must be greater than 0.")

    bucket_name = _validate_bucket(bucket)

    if idempotency_key:
        existing = WalletLedger.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            incr_counter("wallet_idempotent_hits_total", 1)
            return _ledger_to_delta(existing)

    user = User.objects.select_for_update().get(id=user_id)

    deposit_before = safe_int(user.deposit_balance)
    winning_before = safe_int(user.winning_balance)
    total_before = deposit_before + winning_before

    if bucket_name == WalletLedger.Bucket.DEPOSIT:
        bucket_before = deposit_before
        user.deposit_balance = deposit_before + amount
        bucket_after = safe_int(user.deposit_balance)
    else:
        bucket_before = winning_before
        user.winning_balance = winning_before + amount
        bucket_after = safe_int(user.winning_balance)

    user.wallet_balance = safe_int(user.deposit_balance) + safe_int(user.winning_balance)
    user.save(update_fields=["deposit_balance", "winning_balance", "wallet_balance", "updated_at"])

    try:
        entry = WalletLedger.objects.create(
            user=user,
            direction=WalletLedger.Direction.CREDIT,
            bucket=bucket_name,
            amount=amount,
            bucket_balance_before=bucket_before,
            bucket_balance_after=bucket_after,
            wallet_balance_before=total_before,
            wallet_balance_after=user.wallet_balance,
            idempotency_key=idempotency_key,
            external_reference=external_reference,
            source_model=source_model,
            source_id=source_id,
            metadata=metadata or {},
        )
    except IntegrityError as exc:
        if not idempotency_key:
            raise
        existing = WalletLedger.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return _ledger_to_delta(existing)
        raise WalletError("Could not write wallet ledger entry.") from exc

    delta = _ledger_to_delta(entry)
    _emit_wallet_observation(
        direction=WalletLedger.Direction.CREDIT,
        user_id=user.id,
        bucket=bucket_name,
        amount=amount,
        bucket_before=delta.bucket_before,
        bucket_after=delta.bucket_after,
        total_before=delta.total_before,
        total_after=delta.total_after,
        idempotency_key=idempotency_key,
        source_model=source_model,
        source_id=source_id,
        external_reference=external_reference,
    )
    return delta


@transaction.atomic
def debit_wallet(
    *,
    user_id,
    amount: int,
    bucket: str,
    idempotency_key: str | None = None,
    external_reference: str | None = None,
    source_model: str | None = None,
    source_id: str | None = None,
    metadata: dict | None = None,
) -> WalletDelta:
    if amount <= 0:
        raise WalletError("Amount must be greater than 0.")

    bucket_name = _validate_bucket(bucket)

    if idempotency_key:
        existing = WalletLedger.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            incr_counter("wallet_idempotent_hits_total", 1)
            return _ledger_to_delta(existing)

    user = User.objects.select_for_update().get(id=user_id)

    deposit_before = safe_int(user.deposit_balance)
    winning_before = safe_int(user.winning_balance)
    total_before = deposit_before + winning_before

    if bucket_name == WalletLedger.Bucket.DEPOSIT:
        if deposit_before < amount:
            raise WalletError("Insufficient deposit balance.")
        bucket_before = deposit_before
        user.deposit_balance = deposit_before - amount
        bucket_after = safe_int(user.deposit_balance)
    else:
        if winning_before < amount:
            raise WalletError("Insufficient winning balance.")
        bucket_before = winning_before
        user.winning_balance = winning_before - amount
        bucket_after = safe_int(user.winning_balance)

    user.wallet_balance = safe_int(user.deposit_balance) + safe_int(user.winning_balance)
    user.save(update_fields=["deposit_balance", "winning_balance", "wallet_balance", "updated_at"])

    try:
        entry = WalletLedger.objects.create(
            user=user,
            direction=WalletLedger.Direction.DEBIT,
            bucket=bucket_name,
            amount=amount,
            bucket_balance_before=bucket_before,
            bucket_balance_after=bucket_after,
            wallet_balance_before=total_before,
            wallet_balance_after=user.wallet_balance,
            idempotency_key=idempotency_key,
            external_reference=external_reference,
            source_model=source_model,
            source_id=source_id,
            metadata=metadata or {},
        )
    except IntegrityError as exc:
        if not idempotency_key:
            raise
        existing = WalletLedger.objects.filter(idempotency_key=idempotency_key).first()
        if existing:
            return _ledger_to_delta(existing)
        raise WalletError("Could not write wallet ledger entry.") from exc

    delta = _ledger_to_delta(entry)
    _emit_wallet_observation(
        direction=WalletLedger.Direction.DEBIT,
        user_id=user.id,
        bucket=bucket_name,
        amount=amount,
        bucket_before=delta.bucket_before,
        bucket_after=delta.bucket_after,
        total_before=delta.total_before,
        total_after=delta.total_after,
        idempotency_key=idempotency_key,
        source_model=source_model,
        source_id=source_id,
        external_reference=external_reference,
    )
    return delta
