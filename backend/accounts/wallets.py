from __future__ import annotations

from dataclasses import dataclass


class WalletError(ValueError):
    pass


@dataclass(slots=True)
class WalletDelta:
    bucket: str
    bucket_before: int
    bucket_after: int
    total_before: int
    total_after: int


def _safe_int(value: int | None) -> int:
    return int(value or 0)


def _persist_wallet(user) -> None:
    user.wallet_balance = _safe_int(user.deposit_balance) + _safe_int(user.winning_balance)
    update_fields = ["deposit_balance", "winning_balance", "wallet_balance"]
    if hasattr(user, "updated_at"):
        update_fields.append("updated_at")
    user.save(update_fields=update_fields)


def credit_wallet(user, *, amount: int, bucket: str = "deposit") -> WalletDelta:
    if amount <= 0:
        raise WalletError("amount must be greater than 0.")
    if bucket not in {"deposit", "winning"}:
        raise WalletError("bucket must be either 'deposit' or 'winning'.")

    deposit_before = _safe_int(user.deposit_balance)
    winning_before = _safe_int(user.winning_balance)
    total_before = deposit_before + winning_before

    if bucket == "deposit":
        user.deposit_balance = deposit_before + amount
        bucket_before = deposit_before
        bucket_after = _safe_int(user.deposit_balance)
    else:
        user.winning_balance = winning_before + amount
        bucket_before = winning_before
        bucket_after = _safe_int(user.winning_balance)

    _persist_wallet(user)
    total_after = _safe_int(user.wallet_balance)
    return WalletDelta(
        bucket=bucket,
        bucket_before=bucket_before,
        bucket_after=bucket_after,
        total_before=total_before,
        total_after=total_after,
    )


def debit_wallet(user, *, amount: int, bucket: str = "deposit") -> WalletDelta:
    if amount <= 0:
        raise WalletError("amount must be greater than 0.")
    if bucket not in {"deposit", "winning"}:
        raise WalletError("bucket must be either 'deposit' or 'winning'.")

    deposit_before = _safe_int(user.deposit_balance)
    winning_before = _safe_int(user.winning_balance)
    total_before = deposit_before + winning_before

    if bucket == "deposit":
        if deposit_before < amount:
            raise WalletError("Insufficient deposit balance.")
        user.deposit_balance = deposit_before - amount
        bucket_before = deposit_before
        bucket_after = _safe_int(user.deposit_balance)
    else:
        if winning_before < amount:
            raise WalletError("Insufficient winning balance.")
        user.winning_balance = winning_before - amount
        bucket_before = winning_before
        bucket_after = _safe_int(user.winning_balance)

    _persist_wallet(user)
    total_after = _safe_int(user.wallet_balance)
    return WalletDelta(
        bucket=bucket,
        bucket_before=bucket_before,
        bucket_after=bucket_after,
        total_before=total_before,
        total_after=total_after,
    )
