from __future__ import annotations

from accounts.services.wallet_service import WalletDelta, WalletError
from accounts.services.wallet_service import credit_wallet as service_credit_wallet
from accounts.services.wallet_service import debit_wallet as service_debit_wallet


def credit_wallet(
    user,
    *,
    amount: int,
    bucket: str = "deposit",
    idempotency_key: str | None = None,
    external_reference: str | None = None,
    source_model: str | None = None,
    source_id: str | None = None,
    metadata: dict | None = None,
) -> WalletDelta:
    return service_credit_wallet(
        user_id=user.id,
        amount=amount,
        bucket=bucket,
        idempotency_key=idempotency_key,
        external_reference=external_reference,
        source_model=source_model,
        source_id=source_id,
        metadata=metadata,
    )


def debit_wallet(
    user,
    *,
    amount: int,
    bucket: str = "deposit",
    idempotency_key: str | None = None,
    external_reference: str | None = None,
    source_model: str | None = None,
    source_id: str | None = None,
    metadata: dict | None = None,
) -> WalletDelta:
    return service_debit_wallet(
        user_id=user.id,
        amount=amount,
        bucket=bucket,
        idempotency_key=idempotency_key,
        external_reference=external_reference,
        source_model=source_model,
        source_id=source_id,
        metadata=metadata,
    )
