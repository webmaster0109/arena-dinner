from __future__ import annotations

import base64
import hashlib
import hmac
import json
from dataclasses import dataclass
from typing import Any
from urllib import error, request

from django.conf import settings


class CashfreeServiceError(Exception):
    """Raised when Cashfree API interaction fails."""


@dataclass(slots=True)
class CashfreeOrder:
    order_id: str
    cf_order_id: str
    payment_session_id: str
    order_amount: float
    order_currency: str
    order_status: str


class CashfreeService:
    PROD_BASE_URL = "https://api.cashfree.com/pg"
    SANDBOX_BASE_URL = "https://sandbox.cashfree.com/pg"

    def __init__(
        self,
        *,
        app_id: str,
        secret_key: str,
        webhook_secret: str | None = None,
        env: str = "SANDBOX",
        api_version: str = "2023-08-01",
        default_currency: str = "INR",
    ):
        self.app_id = app_id.strip()
        self.secret_key = secret_key.strip()
        self.webhook_secret = (webhook_secret or "").strip() or self.secret_key
        self.env = (env or "SANDBOX").upper()
        self.api_version = api_version.strip() or "2023-08-01"
        self.default_currency = default_currency.strip() or "INR"

    @property
    def base_url(self) -> str:
        return self.PROD_BASE_URL if self.env == "PRODUCTION" else self.SANDBOX_BASE_URL

    @property
    def is_configured(self) -> bool:
        return bool(self.app_id and self.secret_key)

    def _headers(self) -> dict[str, str]:
        return {
            "x-api-version": self.api_version,
            "x-client-id": self.app_id,
            "x-client-secret": self.secret_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def _request(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if not self.is_configured:
            raise CashfreeServiceError("Cashfree credentials are not configured.")

        body = None
        if payload is not None:
            body = json.dumps(payload).encode("utf-8")

        req = request.Request(
            url=f"{self.base_url}{path}",
            data=body,
            headers=self._headers(),
            method=method,
        )

        try:
            with request.urlopen(req, timeout=25) as resp:  # noqa: S310
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except error.HTTPError as exc:
            raw_error = exc.read().decode("utf-8", errors="ignore")
            detail = raw_error or f"Cashfree API failed with status {exc.code}."
            try:
                parsed = json.loads(raw_error)
                if isinstance(parsed, dict):
                    detail = str(parsed.get("message") or parsed.get("error_description") or detail)
            except Exception:  # noqa: BLE001
                pass
            raise CashfreeServiceError(detail) from exc
        except error.URLError as exc:
            raise CashfreeServiceError("Unable to reach Cashfree API.") from exc

    def create_order(
        self,
        *,
        amount_rupees: int,
        receipt: str,
        customer_id: str,
        customer_name: str,
        customer_email: str,
        customer_phone: str,
        notes: dict[str, Any] | None = None,
        currency: str | None = None,
        return_url: str | None = None,
        notify_url: str | None = None,
        order_note: str | None = None,
    ) -> CashfreeOrder:
        if amount_rupees <= 0:
            raise CashfreeServiceError("Amount must be greater than 0.")

        payload: dict[str, Any] = {
            "order_id": receipt[:45],
            "order_amount": float(amount_rupees),
            "order_currency": currency or self.default_currency,
            "customer_details": {
                "customer_id": (customer_id or f"cust_{receipt}")[:50],
                "customer_name": (customer_name or "Player")[:100],
                "customer_email": customer_email or "no-reply@arenadinner.com",
                "customer_phone": (customer_phone or "9999999999")[:15],
            },
        }
        order_meta: dict[str, Any] = {}
        if return_url:
            order_meta["return_url"] = return_url
        if notify_url:
            order_meta["notify_url"] = notify_url
        if order_meta:
            payload["order_meta"] = order_meta
        if order_note:
            payload["order_note"] = order_note[:200]
        if notes:
            payload["order_tags"] = {str(k)[:50]: str(v)[:100] for k, v in notes.items()}

        data = self._request("POST", "/orders", payload=payload)
        order_id = str(data.get("order_id") or "")
        session_id = str(data.get("payment_session_id") or "")
        if not order_id or not session_id:
            raise CashfreeServiceError("Cashfree did not return a valid order/session id.")
        return CashfreeOrder(
            order_id=order_id,
            cf_order_id=str(data.get("cf_order_id") or ""),
            payment_session_id=session_id,
            order_amount=float(data.get("order_amount") or payload["order_amount"]),
            order_currency=str(data.get("order_currency") or payload["order_currency"]),
            order_status=str(data.get("order_status") or "ACTIVE"),
        )

    def fetch_order(self, order_id: str) -> dict[str, Any]:
        if not order_id:
            raise CashfreeServiceError("order_id is required.")
        return self._request("GET", f"/orders/{order_id}")

    def fetch_payments(self, order_id: str) -> list[dict[str, Any]]:
        if not order_id:
            raise CashfreeServiceError("order_id is required.")
        data = self._request("GET", f"/orders/{order_id}/payments")
        if isinstance(data, list):
            return data
        return []

    def verify_webhook_signature(self, *, body: bytes, signature: str, timestamp: str) -> bool:
        if not signature or not timestamp:
            return False
        message = timestamp.encode("utf-8") + body
        generated = base64.b64encode(
            hmac.new(self.webhook_secret.encode("utf-8"), message, hashlib.sha256).digest()
        ).decode("utf-8")
        return hmac.compare_digest(generated, signature)


def get_cashfree_service() -> CashfreeService:
    return CashfreeService(
        app_id=settings.CASHFREE_APP_ID,
        secret_key=settings.CASHFREE_SECRET_KEY,
        webhook_secret=settings.CASHFREE_WEBHOOK_SECRET,
        env=settings.CASHFREE_ENV,
        api_version=settings.CASHFREE_API_VERSION,
        default_currency=settings.CASHFREE_CURRENCY,
    )


# ---------------------------------------------------------------------------
# Cashfree Payouts (separate product, separate credentials)
# ---------------------------------------------------------------------------


class CashfreePayoutError(Exception):
    """Raised when Cashfree Payouts API interaction fails."""


@dataclass(slots=True)
class CashfreeTransfer:
    transfer_id: str
    cf_transfer_id: str
    status: str
    status_description: str
    transfer_amount: float
    transfer_utr: str | None


class CashfreePayoutService:
    PROD_BASE_URL = "https://api.cashfree.com/payout"
    SANDBOX_BASE_URL = "https://sandbox.cashfree.com/payout"

    def __init__(
        self,
        *,
        client_id: str,
        client_secret: str,
        webhook_secret: str | None = None,
        env: str = "SANDBOX",
        api_version: str = "2024-01-01",
    ):
        self.client_id = client_id.strip()
        self.client_secret = client_secret.strip()
        self.webhook_secret = (webhook_secret or "").strip() or self.client_secret
        self.env = (env or "SANDBOX").upper()
        self.api_version = api_version.strip() or "2024-01-01"

    @property
    def base_url(self) -> str:
        return self.PROD_BASE_URL if self.env == "PRODUCTION" else self.SANDBOX_BASE_URL

    @property
    def is_configured(self) -> bool:
        return bool(self.client_id and self.client_secret)

    def _headers(self) -> dict[str, str]:
        return {
            "x-api-version": self.api_version,
            "x-client-id": self.client_id,
            "x-client-secret": self.client_secret,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def _request(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
        *,
        query: str | None = None,
    ) -> dict[str, Any]:
        if not self.is_configured:
            raise CashfreePayoutError("Cashfree Payouts credentials are not configured.")

        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        url = f"{self.base_url}{path}"
        if query:
            url = f"{url}?{query}"

        req = request.Request(url=url, data=body, headers=self._headers(), method=method)
        try:
            with request.urlopen(req, timeout=25) as resp:  # noqa: S310
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except error.HTTPError as exc:
            raw_error = exc.read().decode("utf-8", errors="ignore")
            detail = raw_error or f"Cashfree Payouts failed with status {exc.code}."
            try:
                parsed = json.loads(raw_error)
                if isinstance(parsed, dict):
                    detail = str(parsed.get("message") or parsed.get("error_description") or detail)
            except Exception:  # noqa: BLE001
                pass
            raise CashfreePayoutError(detail) from exc
        except error.URLError as exc:
            raise CashfreePayoutError("Unable to reach Cashfree Payouts API.") from exc

    def create_beneficiary(
        self,
        *,
        beneficiary_id: str,
        beneficiary_name: str,
        email: str | None = None,
        phone: str | None = None,
        vpa: str | None = None,
        bank_account_number: str | None = None,
        bank_ifsc: str | None = None,
    ) -> dict[str, Any]:
        if not (vpa or (bank_account_number and bank_ifsc)):
            raise CashfreePayoutError("Must provide either VPA or (bank_account_number + bank_ifsc).")

        contact_details: dict[str, Any] = {}
        if email:
            contact_details["beneficiary_email"] = email
        if phone:
            contact_details["beneficiary_phone"] = phone[:15]
        instrument: dict[str, Any] = {}
        if vpa:
            instrument["vpa"] = vpa
        if bank_account_number and bank_ifsc:
            instrument["bank_account_number"] = bank_account_number
            instrument["bank_ifsc"] = bank_ifsc

        payload: dict[str, Any] = {
            "beneficiary_id": beneficiary_id[:50],
            "beneficiary_name": (beneficiary_name or "Player")[:100],
            "beneficiary_instrument_details": instrument,
        }
        if contact_details:
            payload["beneficiary_contact_details"] = contact_details
        return self._request("POST", "/beneficiary", payload=payload)

    def fetch_beneficiary(self, beneficiary_id: str) -> dict[str, Any] | None:
        try:
            return self._request("GET", "/beneficiary", query=f"beneficiary_id={beneficiary_id}")
        except CashfreePayoutError:
            return None

    def ensure_beneficiary(self, **kwargs: Any) -> dict[str, Any]:
        existing = self.fetch_beneficiary(kwargs["beneficiary_id"])
        if existing and existing.get("beneficiary_id"):
            return existing
        return self.create_beneficiary(**kwargs)

    def initiate_transfer(
        self,
        *,
        transfer_id: str,
        amount_rupees: float,
        beneficiary_id: str,
        transfer_mode: str = "upi",
        remarks: str | None = None,
    ) -> CashfreeTransfer:
        if amount_rupees <= 0:
            raise CashfreePayoutError("Amount must be greater than 0.")

        payload: dict[str, Any] = {
            "transfer_id": transfer_id[:40],
            "transfer_amount": float(amount_rupees),
            "transfer_mode": transfer_mode,
            "beneficiary_details": {"beneficiary_id": beneficiary_id[:50]},
        }
        if remarks:
            payload["transfer_remarks"] = remarks[:100]

        data = self._request("POST", "/transfers", payload=payload)
        return CashfreeTransfer(
            transfer_id=str(data.get("transfer_id") or transfer_id),
            cf_transfer_id=str(data.get("cf_transfer_id") or ""),
            status=str(data.get("status") or "PENDING"),
            status_description=str(data.get("status_description") or ""),
            transfer_amount=float(data.get("transfer_amount") or amount_rupees),
            transfer_utr=(str(data.get("transfer_utr")) if data.get("transfer_utr") else None),
        )

    def fetch_transfer(self, transfer_id: str) -> dict[str, Any]:
        return self._request("GET", "/transfers", query=f"transfer_id={transfer_id}")

    def verify_webhook_signature(self, *, body: bytes, signature: str, timestamp: str) -> bool:
        if not signature or not timestamp:
            return False
        message = timestamp.encode("utf-8") + body
        generated = base64.b64encode(
            hmac.new(self.webhook_secret.encode("utf-8"), message, hashlib.sha256).digest()
        ).decode("utf-8")
        return hmac.compare_digest(generated, signature)


def get_cashfree_payout_service() -> CashfreePayoutService:
    return CashfreePayoutService(
        client_id=settings.CASHFREE_PAYOUT_CLIENT_ID,
        client_secret=settings.CASHFREE_PAYOUT_CLIENT_SECRET,
        webhook_secret=settings.CASHFREE_PAYOUT_WEBHOOK_SECRET,
        env=settings.CASHFREE_ENV,
        api_version=settings.CASHFREE_PAYOUT_API_VERSION,
    )
