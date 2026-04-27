from __future__ import annotations

import base64
import hashlib
import hmac
import json
import uuid
from datetime import datetime, timezone
from dataclasses import dataclass
from typing import Any
from urllib import error, request

from django.conf import settings


def _httpx():
    try:
        import httpx
    except ImportError as exc:  # pragma: no cover - dependency is installed in production requirements.
        raise RuntimeError("httpx is required for async payment clients.") from exc
    return httpx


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

    async def _async_request(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if not self.is_configured:
            raise CashfreeServiceError("Cashfree credentials are not configured.")

        httpx = _httpx()
        try:
            async with httpx.AsyncClient(timeout=25) as client:
                response = await client.request(
                    method,
                    f"{self.base_url}{path}",
                    json=payload,
                    headers=self._headers(),
                )
                response.raise_for_status()
                return response.json() if response.content else {}
        except httpx.HTTPStatusError as exc:
            detail = exc.response.text or f"Cashfree API failed with status {exc.response.status_code}."
            try:
                parsed = exc.response.json()
                if isinstance(parsed, dict):
                    detail = str(parsed.get("message") or parsed.get("error_description") or detail)
            except Exception:  # noqa: BLE001
                pass
            raise CashfreeServiceError(detail) from exc
        except httpx.RequestError as exc:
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

    async def async_create_order(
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

        data = await self._async_request("POST", "/orders", payload=payload)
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

    async def async_fetch_order(self, order_id: str) -> dict[str, Any]:
        if not order_id:
            raise CashfreeServiceError("order_id is required.")
        return await self._async_request("GET", f"/orders/{order_id}")

    def fetch_payments(self, order_id: str) -> list[dict[str, Any]]:
        if not order_id:
            raise CashfreeServiceError("order_id is required.")
        data = self._request("GET", f"/orders/{order_id}/payments")
        if isinstance(data, list):
            return data
        return []

    async def async_fetch_payments(self, order_id: str) -> list[dict[str, Any]]:
        if not order_id:
            raise CashfreeServiceError("order_id is required.")
        data = await self._async_request("GET", f"/orders/{order_id}/payments")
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


# ---------------------------------------------------------------------------
# Cashfree Verification (KYC) — PAN + Aadhaar OTP
# ---------------------------------------------------------------------------


class CashfreeVerificationError(Exception):
    """Raised when Cashfree Verification API interaction fails."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        error_code: str | None = None,
        raw: Any | None = None,
    ):
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.raw = raw


@dataclass(slots=True)
class PANVerifyResult:
    ref_id: str
    pan_number: str
    name_on_pan: str
    is_valid: bool
    raw: dict


@dataclass(slots=True)
class AadhaarOTPResult:
    ref_id: str
    status: str  # "OTP_SENT" or similar
    raw: dict


@dataclass(slots=True)
class AadhaarVerifyResult:
    ref_id: str
    aadhaar_number_last4: str
    name: str
    dob: str
    address: str
    is_valid: bool
    raw: dict


class CashfreeVerificationService:
    """
    Wraps Cashfree Verification API v2.
    Docs: https://docs.cashfree.com/docs/verification-suite-api
    Production:  https://api.cashfree.com/verification
    Sandbox:     https://sandbox.cashfree.com/verification
    """

    PROD_BASE_URL = "https://api.cashfree.com/verification"
    SANDBOX_BASE_URL = "https://sandbox.cashfree.com/verification"
    API_VERSION = "2024-12-01"

    def __init__(self, *, app_id: str, secret_key: str, env: str = "SANDBOX", api_version: str | None = None):
        self.app_id = app_id.strip()
        self.secret_key = secret_key.strip()
        self.env = (env or "SANDBOX").upper()
        self.api_version = (api_version or self.API_VERSION).strip() or self.API_VERSION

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
            raise CashfreeVerificationError("Cashfree Verification credentials are not configured.")

        body = json.dumps(payload).encode("utf-8") if payload is not None else None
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
            detail = raw_error or f"Cashfree Verification failed with status {exc.code}."
            parsed_data: dict[str, Any] | None = None
            error_code: str | None = None
            try:
                parsed = json.loads(raw_error)
                if isinstance(parsed, dict):
                    parsed_data = parsed
                    error_code = str(parsed.get("code") or parsed.get("error_code") or "") or None
                    detail = str(
                        parsed.get("message")
                        or parsed.get("error_msg")
                        or parsed.get("error_description")
                        or parsed.get("detail")
                        or detail
                    )
            except Exception:  # noqa: BLE001
                pass
            raise CashfreeVerificationError(
                detail,
                status_code=exc.code,
                error_code=error_code,
                raw=parsed_data or raw_error,
            ) from exc
        except error.URLError as exc:
            raise CashfreeVerificationError("Unable to reach Cashfree Verification API.", raw=str(exc)) from exc

    # ------------------------------------------------------------------
    # PAN Verification
    # ------------------------------------------------------------------

    def verify_pan(self, *, pan_number: str, name: str | None = None) -> PANVerifyResult:
        """
        Verify a PAN card via Cashfree Verification API.
        POST /pan/verify
        """
        pan_number = pan_number.strip().upper()
        import re
        if not re.match(r"^[A-Z]{5}[0-9]{4}[A-Z]$", pan_number):
            raise CashfreeVerificationError("Invalid PAN format. Must be like ABCDE1234F.")

        payload: dict[str, Any] = {"pan": pan_number}
        if name:
            payload["name"] = name.strip()[:100]

        data = self._request("POST", "/pan/verify", payload=payload)

        # Cashfree Verification API response fields
        ref_id = str(data.get("verificationId") or data.get("ref_id") or "")
        is_valid = str(data.get("status") or "").upper() in {"SUCCESS", "VALID", "VERIFIED"}
        name_on_pan = str(
            data.get("name")
            or data.get("name_on_pan")
            or (data.get("data") or {}).get("name")
            or ""
        )
        return PANVerifyResult(
            ref_id=ref_id,
            pan_number=pan_number,
            name_on_pan=name_on_pan,
            is_valid=is_valid,
            raw=data,
        )

    # ------------------------------------------------------------------
    # Aadhaar OTP Flow
    # ------------------------------------------------------------------

    def aadhaar_generate_otp(self, *, aadhaar_number: str) -> AadhaarOTPResult:
        """
        Step 1: Generate Aadhaar OTP.
        POST /aadhaar/generateOtp
        Returns a ref_id that must be used in verify_aadhaar_otp.
        """
        import re
        aadhaar_clean = re.sub(r"\s", "", aadhaar_number)
        if not re.match(r"^\d{12}$", aadhaar_clean):
            raise CashfreeVerificationError("Aadhaar number must be exactly 12 digits.")

        payload = {"aadhaar_number": aadhaar_clean}
        data = self._request("POST", "/aadhaar/generateOtp", payload=payload)

        ref_id = str(data.get("ref_id") or data.get("verificationId") or data.get("request_id") or "")
        otp_status = str(data.get("status") or "OTP_SENT")
        return AadhaarOTPResult(ref_id=ref_id, status=otp_status, raw=data)

    def aadhaar_verify_otp(self, *, ref_id: str, otp: str) -> AadhaarVerifyResult:
        """
        Step 2: Verify Aadhaar OTP and retrieve masked details.
        POST /aadhaar/verifyOtp
        """
        otp_clean = otp.strip()
        if not otp_clean.isdigit() or len(otp_clean) not in {4, 6}:
            raise CashfreeVerificationError("OTP must be 4 or 6 digits.")

        payload = {"ref_id": ref_id, "otp": otp_clean}
        data = self._request("POST", "/aadhaar/verifyOtp", payload=payload)

        is_valid = str(data.get("status") or "").upper() in {"SUCCESS", "VALID", "VERIFIED"}
        aadhaar_data: dict[str, Any] = data.get("data") or data

        name = str(
            aadhaar_data.get("name") or aadhaar_data.get("full_name") or ""
        )
        dob = str(aadhaar_data.get("dob") or aadhaar_data.get("date_of_birth") or "")
        address_raw = aadhaar_data.get("address") or aadhaar_data.get("split_address") or ""
        if isinstance(address_raw, dict):
            address = ", ".join(str(v) for v in address_raw.values() if v)
        else:
            address = str(address_raw)
        aadhaar_last4 = str(
            aadhaar_data.get("masked_aadhaar_number") or aadhaar_data.get("aadhaar_number") or ""
        )[-4:]

        return AadhaarVerifyResult(
            ref_id=ref_id,
            aadhaar_number_last4=aadhaar_last4,
            name=name,
            dob=dob,
            address=address[:500],
            is_valid=is_valid,
            raw=data,
        )


def get_cashfree_verification_service() -> CashfreeVerificationService:
    return CashfreeVerificationService(
        app_id=settings.CASHFREE_VERIFICATION_CLIENT_ID,
        secret_key=settings.CASHFREE_VERIFICATION_CLIENT_SECRET,
        env=settings.CASHFREE_VERIFICATION_ENV,
        api_version=settings.CASHFREE_VERIFICATION_API_VERSION,
    )


# ---------------------------------------------------------------------------
# Cashfree Phone OTP Verification (used in KYC-off withdrawal flow)
# Uses the same Verification Suite endpoint: POST /phone/otp/verify
# ---------------------------------------------------------------------------


@dataclass(slots=True)
class PhoneOTPSendResult:
    ref_id: str
    status: str
    raw: dict


@dataclass(slots=True)
class PhoneOTPVerifyResult:
    ref_id: str
    is_valid: bool
    phone_number: str
    raw: dict


class CashfreePhoneOTPService:
    """
    Sends and verifies OTP to an Indian mobile number via Cashfree Verification Suite.
    Reuses the same app_id/secret_key as the main verification service.
    """

    PROD_BASE_URL = "https://api.cashfree.com/verification"
    SANDBOX_BASE_URL = "https://sandbox.cashfree.com/verification"
    API_VERSION = "2024-12-01"

    def __init__(self, *, app_id: str, secret_key: str, env: str = "SANDBOX", api_version: str | None = None):
        self.app_id = app_id.strip()
        self.secret_key = secret_key.strip()
        self.env = (env or "SANDBOX").upper()
        self.api_version = (api_version or self.API_VERSION).strip() or self.API_VERSION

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

    def _request(self, method: str, path: str, payload: dict[str, Any]) -> dict[str, Any]:
        if not self.is_configured:
            raise CashfreeVerificationError("Cashfree phone OTP credentials are not configured.")
        body = json.dumps(payload).encode("utf-8")
        req = request.Request(
            url=f"{self.base_url}{path}",
            data=body,
            headers=self._headers(),
            method=method,
        )
        try:
            with request.urlopen(req, timeout=20) as resp:  # noqa: S310
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except error.HTTPError as exc:
            raw_err = exc.read().decode("utf-8", errors="ignore")
            detail = raw_err or f"Cashfree phone OTP failed with status {exc.code}."
            parsed_data: dict[str, Any] | None = None
            error_code: str | None = None
            try:
                parsed = json.loads(raw_err)
                if isinstance(parsed, dict):
                    parsed_data = parsed
                    error_code = str(parsed.get("code") or parsed.get("error_code") or "") or None
                    detail = str(
                        parsed.get("message")
                        or parsed.get("error_msg")
                        or parsed.get("error_description")
                        or parsed.get("detail")
                        or detail
                    )
            except Exception:  # noqa: BLE001
                pass
            raise CashfreeVerificationError(
                detail,
                status_code=exc.code,
                error_code=error_code,
                raw=parsed_data or raw_err,
            ) from exc
        except error.URLError as exc:
            raise CashfreeVerificationError("Unable to reach Cashfree OTP API.", raw=str(exc)) from exc

    def send_otp(self, *, phone_number: str) -> PhoneOTPSendResult:
        """
        POST /mobile360/otp/send
        Sends OTP to Indian mobile. phone_number must be 10-digit local or with +91.
        """
        import re
        clean = re.sub(r"[\s\-\(\)]", "", phone_number)
        if clean.startswith("+91"):
            clean = clean[3:]
        if clean.startswith("91") and len(clean) == 12:
            clean = clean[2:]
        if not re.match(r"^\d{10}$", clean):
            raise CashfreeVerificationError("Phone number must be a valid 10-digit Indian mobile number.")

        verification_id = f"pv_{uuid.uuid4().hex[:24]}"
        consent_timestamp = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
        payload = {
            "mobile_number": clean,
            "verification_id": verification_id,
            "name": "ArenaDinner User",
            "user_consent": {
                "timestamp": consent_timestamp,
                "purpose": "User consent to verify mobile ownership for withdrawal security.",
                "obtained": True,
                "type": "EXPLICIT",
            },
            "notification_modes": ["SMS"],
        }
        try:
            data = self._request("POST", "/mobile360/otp/send", payload)
        except CashfreeVerificationError as exc:
            # Backward compatibility for older Cashfree verification routes.
            error_text = str(exc).lower()
            if exc.status_code != 404 and "route not found" not in error_text and "404" not in error_text:
                raise
            data = self._request("POST", "/phone/otp", {"phone": clean})

        ref_id = str(
            data.get("verification_id")
            or data.get("ref_id")
            or data.get("verificationId")
            or data.get("request_id")
            or verification_id
        )
        if not ref_id:
            raise CashfreeVerificationError("Cashfree OTP response did not include verification reference.")
        otp_status = str(data.get("status") or "OTP_SENT")
        return PhoneOTPSendResult(ref_id=ref_id, status=otp_status, raw=data)

    def verify_otp(self, *, ref_id: str, otp: str, phone_number: str) -> PhoneOTPVerifyResult:
        """
        POST /mobile360/otp/verify
        Verifies OTP against the ref_id from send_otp.
        """
        otp_clean = otp.strip()
        if not otp_clean.isdigit() or len(otp_clean) not in {4, 6}:
            raise CashfreeVerificationError("OTP must be 4 or 6 digits.")

        import re
        clean = re.sub(r"[\s\-\(\)]", "", phone_number)
        if clean.startswith("+91"):
            clean = clean[3:]
        if clean.startswith("91") and len(clean) == 12:
            clean = clean[2:]

        payload = {
            "verification_id": ref_id,
            "otp": otp_clean,
        }
        try:
            data = self._request("POST", "/mobile360/otp/verify", payload)
        except CashfreeVerificationError as exc:
            # Backward compatibility for older Cashfree verification routes.
            error_text = str(exc).lower()
            if exc.status_code != 404 and "route not found" not in error_text and "404" not in error_text:
                raise
            data = self._request("POST", "/phone/otp/verify", {"ref_id": ref_id, "otp": otp_clean})

        status_raw = str(data.get("status") or "").upper()
        is_valid = status_raw in {"SUCCESS", "VALID", "VERIFIED"} or bool(
            data.get("is_valid") or data.get("verified") or data.get("otp_valid")
        )
        return PhoneOTPVerifyResult(
            ref_id=ref_id,
            is_valid=is_valid,
            phone_number=phone_number,
            raw=data,
        )


def get_cashfree_phone_otp_service() -> CashfreePhoneOTPService:
    return CashfreePhoneOTPService(
        app_id=settings.CASHFREE_VERIFICATION_CLIENT_ID,
        secret_key=settings.CASHFREE_VERIFICATION_CLIENT_SECRET,
        env=settings.CASHFREE_VERIFICATION_ENV,
        api_version=settings.CASHFREE_VERIFICATION_API_VERSION,
    )
