from __future__ import annotations

import logging

from django.conf import settings
from django.db import transaction as db_transaction
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from config.rate_limits import hit_rate_limit, reject_response_for_rule
from payments.services import (
    CashfreeVerificationError,
    get_cashfree_phone_otp_service,
    get_cashfree_verification_service,
)

from .models import KYCAuditLog, KYCProfile, PhoneVerification
from .serializers import (
    AdminKYCActionSerializer,
    AadhaarOTPRequestSerializer,
    AadhaarOTPVerifySerializer,
    KYCAuditLogSerializer,
    KYCProfileSerializer,
    PANSubmitSerializer,
)

logger = logging.getLogger(__name__)


def _get_client_ip(request: Request) -> str | None:
    xff = request.META.get("HTTP_X_FORWARDED_FOR")
    if xff:
        return xff.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR")


def _log_transition(kyc: KYCProfile, *, from_status: str | None, to_status: str, actor=None, note: str | None = None, ip: str | None = None):
    KYCAuditLog.objects.create(
        kyc=kyc,
        actor=actor,
        from_status=from_status,
        to_status=to_status,
        note=note,
        ip_address=ip,
    )


# ---------------------------------------------------------------------------
# Permission helpers
# ---------------------------------------------------------------------------

class IsPlayerOrCaptainRole(permissions.BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.role in {"player", "captain"}


class IsAdminRole(permissions.BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.role == "admin"


# ---------------------------------------------------------------------------
# Player KYC Views
# ---------------------------------------------------------------------------

class KYCStatusView(APIView):
    """GET — returns current KYC status + next required step."""

    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def get(self, request: Request) -> Response:
        kyc, _ = KYCProfile.objects.get_or_create(user=request.user)
        serializer = KYCProfileSerializer(kyc)
        return Response(
            {
                "kyc": serializer.data,
                "is_verified": kyc.is_verified,
                "next_step": _next_step(kyc),
                "can_withdraw": kyc.is_verified,
            }
        )


class KYCVerifyPANView(APIView):
    """
    POST { pan_number }
    Submits PAN to Cashfree Verification. On success moves status to
    pan_verified; on failure moves to pan_failed (retryable).
    """

    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request: Request) -> Response:
        allowed, retry_after = hit_rate_limit("kyc_submit", str(request.user.id))
        if not allowed:
            return reject_response_for_rule("kyc_submit", retry_after)

        kyc, _ = KYCProfile.objects.get_or_create(user=request.user)

        if kyc.status == KYCProfile.Status.VERIFIED:
            return Response({"detail": "KYC already verified.", "kyc": KYCProfileSerializer(kyc).data})

        if kyc.status == KYCProfile.Status.UNDER_REVIEW:
            return Response(
                {"detail": "Your KYC is under review. Please wait for admin approval."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if kyc.status not in {
            KYCProfile.Status.NOT_STARTED,
            KYCProfile.Status.PAN_SUBMITTED,
            KYCProfile.Status.PAN_FAILED,
            KYCProfile.Status.REJECTED,
        }:
            return Response(
                {"detail": f"PAN step cannot be re-submitted in current status: {kyc.status}."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ser = PANSubmitSerializer(data=request.data)
        if not ser.is_valid():
            return Response(ser.errors, status=status.HTTP_400_BAD_REQUEST)

        pan_number: str = ser.validated_data["pan_number"]
        prev_status = kyc.status

        service = get_cashfree_verification_service()
        if not service.is_configured:
            return Response(
                {"detail": "KYC service is not configured. Please contact support."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            result = service.verify_pan(
                pan_number=pan_number,
                name=request.user.display_name or request.user.username,
            )
        except CashfreeVerificationError as exc:
            kyc.status = KYCProfile.Status.PAN_FAILED
            kyc.pan_number = pan_number
            kyc.save(update_fields=["status", "pan_number", "updated_at"])
            _log_transition(
                kyc,
                from_status=prev_status,
                to_status=kyc.status,
                actor=request.user,
                note=f"PAN verification API error: {exc}",
                ip=_get_client_ip(request),
            )
            return Response(
                {"detail": f"PAN verification failed: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        if not result.is_valid:
            kyc.status = KYCProfile.Status.PAN_FAILED
            kyc.pan_number = pan_number
            kyc.pan_cf_ref_id = result.ref_id
            kyc.save(update_fields=["status", "pan_number", "pan_cf_ref_id", "updated_at"])
            _log_transition(
                kyc,
                from_status=prev_status,
                to_status=kyc.status,
                actor=request.user,
                note="PAN not found valid by Cashfree",
                ip=_get_client_ip(request),
            )
            return Response(
                {"detail": "PAN verification failed. Please check your PAN number and try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        kyc.status = KYCProfile.Status.PAN_VERIFIED
        kyc.pan_number = pan_number
        kyc.pan_name = result.name_on_pan or kyc.pan_name
        kyc.pan_cf_ref_id = result.ref_id
        kyc.pan_verified_at = timezone.now()
        kyc.save(update_fields=[
            "status", "pan_number", "pan_name", "pan_cf_ref_id", "pan_verified_at", "updated_at"
        ])
        _log_transition(
            kyc,
            from_status=prev_status,
            to_status=kyc.status,
            actor=request.user,
            note="PAN verified via Cashfree",
            ip=_get_client_ip(request),
        )
        return Response(
            {
                "detail": "PAN verified successfully. Proceed to Aadhaar verification.",
                "kyc": KYCProfileSerializer(kyc).data,
                "next_step": _next_step(kyc),
            }
        )


class KYCAadhaarOTPRequestView(APIView):
    """
    POST { aadhaar_number }
    Sends OTP to the mobile linked with Aadhaar via Cashfree.
    Player must have PAN verified first.
    """

    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request: Request) -> Response:
        allowed, retry_after = hit_rate_limit("otp_send", str(request.user.id))
        if not allowed:
            return reject_response_for_rule("otp_send", retry_after)

        kyc, _ = KYCProfile.objects.get_or_create(user=request.user)

        if kyc.status == KYCProfile.Status.VERIFIED:
            return Response({"detail": "KYC already verified."})

        if kyc.status not in {
            KYCProfile.Status.PAN_VERIFIED,
            KYCProfile.Status.AADHAAR_OTP_SENT,
            KYCProfile.Status.AADHAAR_FAILED,
        }:
            return Response(
                {"detail": "Please complete PAN verification before starting Aadhaar verification."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ser = AadhaarOTPRequestSerializer(data=request.data)
        if not ser.is_valid():
            return Response(ser.errors, status=status.HTTP_400_BAD_REQUEST)

        aadhaar_number: str = ser.validated_data["aadhaar_number"]
        prev_status = kyc.status

        service = get_cashfree_verification_service()
        if not service.is_configured:
            return Response(
                {"detail": "KYC service is not configured. Please contact support."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            result = service.aadhaar_generate_otp(aadhaar_number=aadhaar_number)
        except CashfreeVerificationError as exc:
            kyc.status = KYCProfile.Status.AADHAAR_FAILED
            kyc.save(update_fields=["status", "updated_at"])
            _log_transition(
                kyc,
                from_status=prev_status,
                to_status=kyc.status,
                actor=request.user,
                note=f"Aadhaar OTP request failed: {exc}",
                ip=_get_client_ip(request),
            )
            return Response(
                {"detail": f"Failed to send Aadhaar OTP: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        kyc.status = KYCProfile.Status.AADHAAR_OTP_SENT
        kyc.aadhaar_otp_ref_id = result.ref_id
        kyc.save(update_fields=["status", "aadhaar_otp_ref_id", "updated_at"])
        _log_transition(
            kyc,
            from_status=prev_status,
            to_status=kyc.status,
            actor=request.user,
            note="Aadhaar OTP sent via Cashfree",
            ip=_get_client_ip(request),
        )
        return Response(
            {
                "detail": "OTP sent to the mobile number registered with your Aadhaar. Enter it below.",
                "ref_id": result.ref_id,
                "kyc": KYCProfileSerializer(kyc).data,
                "next_step": _next_step(kyc),
            }
        )


class KYCAadhaarOTPVerifyView(APIView):
    """
    POST { otp }
    Verifies Aadhaar OTP. On success moves to aadhaar_verified,
    then automatically sets status to under_review (waiting admin confirm)
    or VERIFIED directly if auto-approve is acceptable.
    """

    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request: Request) -> Response:
        allowed, retry_after = hit_rate_limit("otp_verify", str(request.user.id))
        if not allowed:
            return reject_response_for_rule("otp_verify", retry_after)

        kyc, _ = KYCProfile.objects.get_or_create(user=request.user)

        if kyc.status == KYCProfile.Status.VERIFIED:
            return Response({"detail": "KYC already verified."})

        if kyc.status != KYCProfile.Status.AADHAAR_OTP_SENT:
            return Response(
                {"detail": "Request a new Aadhaar OTP first."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not kyc.aadhaar_otp_ref_id:
            return Response(
                {"detail": "OTP session expired. Please request a new OTP."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ser = AadhaarOTPVerifySerializer(data=request.data)
        if not ser.is_valid():
            return Response(ser.errors, status=status.HTTP_400_BAD_REQUEST)

        otp: str = ser.validated_data["otp"]
        prev_status = kyc.status

        service = get_cashfree_verification_service()
        if not service.is_configured:
            return Response(
                {"detail": "KYC service is not configured. Please contact support."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            result = service.aadhaar_verify_otp(ref_id=kyc.aadhaar_otp_ref_id, otp=otp)
        except CashfreeVerificationError as exc:
            kyc.status = KYCProfile.Status.AADHAAR_FAILED
            kyc.save(update_fields=["status", "updated_at"])
            _log_transition(
                kyc,
                from_status=prev_status,
                to_status=kyc.status,
                actor=request.user,
                note=f"Aadhaar OTP verification failed: {exc}",
                ip=_get_client_ip(request),
            )
            return Response(
                {"detail": f"Aadhaar verification failed: {exc}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not result.is_valid:
            kyc.status = KYCProfile.Status.AADHAAR_FAILED
            kyc.aadhaar_otp_ref_id = None
            kyc.save(update_fields=["status", "aadhaar_otp_ref_id", "updated_at"])
            _log_transition(
                kyc,
                from_status=prev_status,
                to_status=kyc.status,
                actor=request.user,
                note="Aadhaar OTP invalid or expired",
                ip=_get_client_ip(request),
            )
            return Response(
                {"detail": "Invalid or expired OTP. Please request a new OTP and try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # OTP verified — store masked details and auto-move to VERIFIED
        # (both PAN + Aadhaar confirmed by Cashfree, no manual admin step needed)
        kyc.status = KYCProfile.Status.VERIFIED
        kyc.aadhaar_number_last4 = result.aadhaar_number_last4
        kyc.aadhaar_name = result.name
        kyc.aadhaar_dob = result.dob
        kyc.aadhaar_address = result.address
        kyc.aadhaar_cf_ref_id = result.ref_id
        kyc.aadhaar_verified_at = timezone.now()
        kyc.aadhaar_otp_ref_id = None  # clear — session consumed
        kyc.save(update_fields=[
            "status",
            "aadhaar_number_last4",
            "aadhaar_name",
            "aadhaar_dob",
            "aadhaar_address",
            "aadhaar_cf_ref_id",
            "aadhaar_verified_at",
            "aadhaar_otp_ref_id",
            "updated_at",
        ])
        _log_transition(
            kyc,
            from_status=prev_status,
            to_status=kyc.status,
            actor=request.user,
            note="Aadhaar OTP verified — KYC complete",
            ip=_get_client_ip(request),
        )
        return Response(
            {
                "detail": "KYC verification complete! You can now withdraw your winnings.",
                "kyc": KYCProfileSerializer(kyc).data,
                "is_verified": True,
                "can_withdraw": True,
            }
        )


# ---------------------------------------------------------------------------
# Admin KYC Views
# ---------------------------------------------------------------------------

class AdminKYCListView(APIView):
    """GET — paginated list of all KYC profiles for admin review."""

    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request: Request) -> Response:
        status_filter = request.query_params.get("status", "").strip().lower()
        qs = KYCProfile.objects.select_related("user").order_by("-updated_at")
        if status_filter and status_filter != "all":
            qs = qs.filter(status=status_filter)

        summary = {
            s: KYCProfile.objects.filter(status=s).count()
            for s in [
                KYCProfile.Status.UNDER_REVIEW,
                KYCProfile.Status.VERIFIED,
                KYCProfile.Status.REJECTED,
                KYCProfile.Status.PAN_FAILED,
                KYCProfile.Status.AADHAAR_FAILED,
            ]
        }

        results = []
        for kyc in qs[:200]:
            data = KYCProfileSerializer(kyc).data
            data["user"] = {
                "id": str(kyc.user_id),
                "username": kyc.user.username,
                "email": kyc.user.email,
                "display_name": kyc.user.display_name,
            }
            results.append(data)

        return Response({"summary": summary, "results": results})


class AdminKYCDetailView(APIView):
    """GET + POST — view & action on a single KYC profile."""

    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request: Request, kyc_id: str) -> Response:
        kyc = KYCProfile.objects.select_related("user", "reviewed_by").filter(id=kyc_id).first()
        if kyc is None:
            return Response({"detail": "KYC profile not found."}, status=status.HTTP_404_NOT_FOUND)

        logs = KYCAuditLogSerializer(
            kyc.audit_logs.select_related("actor").order_by("-created_at")[:50], many=True
        ).data
        data = KYCProfileSerializer(kyc).data
        data["user"] = {
            "id": str(kyc.user_id),
            "username": kyc.user.username,
            "email": kyc.user.email,
            "display_name": kyc.user.display_name,
            "phone_number": kyc.user.phone_number,
        }
        data["audit_logs"] = logs
        return Response(data)

    def post(self, request: Request, kyc_id: str) -> Response:
        """Admin manually approve or reject KYC."""
        kyc = (
            KYCProfile.objects.select_related("user")
            .filter(id=kyc_id)
            .first()
        )
        if kyc is None:
            return Response({"detail": "KYC profile not found."}, status=status.HTTP_404_NOT_FOUND)

        ser = AdminKYCActionSerializer(data=request.data)
        if not ser.is_valid():
            return Response(ser.errors, status=status.HTTP_400_BAD_REQUEST)

        action: str = ser.validated_data["action"]
        note: str = ser.validated_data.get("note") or ""
        prev_status = kyc.status

        with db_transaction.atomic():
            if action == "approve":
                kyc.status = KYCProfile.Status.VERIFIED
                kyc.reviewed_by = request.user
                kyc.review_note = note or None
                kyc.reviewed_at = timezone.now()
                kyc.rejection_reason = None
                kyc.save(update_fields=[
                    "status", "reviewed_by", "review_note", "reviewed_at", "rejection_reason", "updated_at"
                ])
            else:
                kyc.status = KYCProfile.Status.REJECTED
                kyc.reviewed_by = request.user
                kyc.review_note = note or None
                kyc.reviewed_at = timezone.now()
                kyc.rejection_reason = note or "KYC rejected by admin."
                kyc.rejected_at = timezone.now()
                kyc.save(update_fields=[
                    "status", "reviewed_by", "review_note", "reviewed_at",
                    "rejection_reason", "rejected_at", "updated_at"
                ])

            _log_transition(
                kyc,
                from_status=prev_status,
                to_status=kyc.status,
                actor=request.user,
                note=note or f"Admin {action}d KYC",
                ip=_get_client_ip(request),
            )

        return Response(
            {
                "detail": f"KYC {action}d successfully.",
                "kyc": KYCProfileSerializer(kyc).data,
            }
        )


class AdminKYCUserView(APIView):
    """GET — look up KYC profile by user_id, for admin dashboards."""

    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request: Request, user_id: str) -> Response:
        kyc = KYCProfile.objects.select_related("user").filter(user_id=user_id).first()
        if kyc is None:
            return Response({"detail": "No KYC profile for this user.", "kyc": None})

        logs = KYCAuditLogSerializer(
            kyc.audit_logs.select_related("actor").order_by("-created_at")[:20], many=True
        ).data
        data = KYCProfileSerializer(kyc).data
        data["audit_logs"] = logs
        return Response(data)


# ---------------------------------------------------------------------------
# Helper
# ---------------------------------------------------------------------------

def _next_step(kyc: KYCProfile) -> str:
    mapping = {
        KYCProfile.Status.NOT_STARTED: "submit_pan",
        KYCProfile.Status.PAN_SUBMITTED: "submit_pan",
        KYCProfile.Status.PAN_FAILED: "submit_pan",
        KYCProfile.Status.REJECTED: "submit_pan",
        KYCProfile.Status.PAN_VERIFIED: "request_aadhaar_otp",
        KYCProfile.Status.AADHAAR_OTP_SENT: "verify_aadhaar_otp",
        KYCProfile.Status.AADHAAR_FAILED: "request_aadhaar_otp",
        KYCProfile.Status.AADHAAR_SUBMITTED: "request_aadhaar_otp",
        KYCProfile.Status.AADHAAR_VERIFIED: "pending_admin_review",
        KYCProfile.Status.UNDER_REVIEW: "pending_admin_review",
        KYCProfile.Status.VERIFIED: "complete",
    }
    return mapping.get(kyc.status, "submit_pan")


# ---------------------------------------------------------------------------
# Phone OTP Verification (used in KYC-off withdrawal flow)
# ---------------------------------------------------------------------------

_PHONE_OTP_EXPIRY_MINUTES = 10
_PHONE_OTP_MAX_ATTEMPTS = 5


def _normalize_indian_phone(value: str | None) -> str:
    import re

    raw = str(value or "").strip()
    if not raw:
        return ""
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits


class PhoneOTPRequestView(APIView):
    """
    POST { phone_number }
    Creates a PhoneVerification session and sends OTP via Cashfree.
    Used in the KYC-off withdrawal path to verify the player's phone.
    """

    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request: Request) -> Response:
        from datetime import timedelta

        phone_raw = str(request.data.get("phone_number") or "").strip()
        if not phone_raw:
            return Response({"detail": "phone_number is required."}, status=status.HTTP_400_BAD_REQUEST)

        allowed, retry_after = hit_rate_limit("otp_send", phone_raw)
        if not allowed:
            return reject_response_for_rule("otp_send", retry_after)

        service = get_cashfree_phone_otp_service()
        if not settings.CASHFREE_PHONE_OTP_ENABLED:
            return Response(
                {
                    "detail": "Phone OTP verification is disabled by platform configuration.",
                    "code": "phone_otp_disabled",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        if not service.is_configured:
            return Response(
                {"detail": "Phone verification service is not configured. Please contact support."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # Invalidate any existing pending sessions for this user
        PhoneVerification.objects.filter(
            user=request.user,
            status=PhoneVerification.Status.PENDING,
        ).update(status=PhoneVerification.Status.EXPIRED)

        try:
            result = service.send_otp(phone_number=phone_raw)
        except CashfreeVerificationError as exc:
            error_text = str(exc)
            lowered = error_text.lower()
            if exc.status_code == 404 or "route not found" in lowered or "404" in lowered:
                logger.warning(
                    "Cashfree Phone OTP unavailable (status=%s, code=%s, raw=%s)",
                    getattr(exc, "status_code", None),
                    getattr(exc, "error_code", None),
                    getattr(exc, "raw", None),
                )
                return Response(
                    {
                        "detail": "Cashfree Phone OTP is not enabled for this account/environment. Disable phone OTP mode or enable Mobile Verification in Cashfree.",
                        "code": "phone_otp_unavailable",
                    },
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
            logger.warning(
                "Cashfree Phone OTP send failed (status=%s, code=%s, error=%s, raw=%s)",
                getattr(exc, "status_code", None),
                getattr(exc, "error_code", None),
                error_text,
                getattr(exc, "raw", None),
            )
            return Response(
                {"detail": f"Failed to send OTP: {error_text}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        # Store session
        clean = _normalize_indian_phone(phone_raw)

        pv = PhoneVerification.objects.create(
            user=request.user,
            phone_number=clean,
            cf_ref_id=result.ref_id,
            status=PhoneVerification.Status.PENDING,
            expires_at=timezone.now() + timedelta(minutes=_PHONE_OTP_EXPIRY_MINUTES),
        )

        return Response(
            {
                "detail": f"OTP sent to +91-XXXXXX{clean[-4:]}. Valid for {_PHONE_OTP_EXPIRY_MINUTES} minutes.",
                "session_id": str(pv.id),
                "expires_in_minutes": _PHONE_OTP_EXPIRY_MINUTES,
            }
        )


class PhoneOTPVerifyView(APIView):
    """
    POST { session_id, otp }
    Verifies OTP and marks PhoneVerification as VERIFIED.
    Returns a short-lived token the withdrawal endpoint consumes.
    """

    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request: Request) -> Response:
        if not settings.CASHFREE_PHONE_OTP_ENABLED:
            return Response(
                {
                    "detail": "Phone OTP verification is disabled by platform configuration.",
                    "code": "phone_otp_disabled",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        session_id = str(request.data.get("session_id") or "").strip()
        otp = str(request.data.get("otp") or "").strip()

        allowed, retry_after = hit_rate_limit("otp_verify", session_id or str(request.user.id))
        if not allowed:
            return reject_response_for_rule("otp_verify", retry_after)

        if not session_id or not otp:
            return Response(
                {"detail": "session_id and otp are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        pv = (
            PhoneVerification.objects.filter(id=session_id, user=request.user)
            .first()
        )
        if pv is None:
            return Response({"detail": "Verification session not found."}, status=status.HTTP_404_NOT_FOUND)

        if pv.status == PhoneVerification.Status.VERIFIED:
            return Response(
                {"detail": "Phone already verified.", "verified": True, "session_id": str(pv.id)}
            )

        if pv.status != PhoneVerification.Status.PENDING:
            return Response(
                {"detail": f"Session is {pv.status}. Please request a new OTP."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if pv.is_expired:
            pv.status = PhoneVerification.Status.EXPIRED
            pv.save(update_fields=["status"])
            return Response(
                {"detail": "OTP session expired. Please request a new OTP."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if pv.attempts >= _PHONE_OTP_MAX_ATTEMPTS:
            pv.status = PhoneVerification.Status.FAILED
            pv.save(update_fields=["status"])
            return Response(
                {"detail": "Too many failed attempts. Please request a new OTP."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        pv.attempts += 1
        pv.save(update_fields=["attempts"])

        service = get_cashfree_phone_otp_service()
        if not service.is_configured:
            return Response(
                {"detail": "Phone verification service is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            result = service.verify_otp(ref_id=pv.cf_ref_id or "", otp=otp, phone_number=pv.phone_number)
        except CashfreeVerificationError as exc:
            return Response(
                {"detail": f"OTP verification failed: {exc}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not result.is_valid:
            remaining = _PHONE_OTP_MAX_ATTEMPTS - pv.attempts
            return Response(
                {
                    "detail": "Incorrect OTP. Please try again.",
                    "attempts_remaining": max(0, remaining),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        pv.status = PhoneVerification.Status.VERIFIED
        pv.verified_at = timezone.now()
        pv.save(update_fields=["status", "verified_at"])

        # Persist verified phone as the current profile phone.
        from accounts.models import User
        User.objects.filter(id=request.user.id).update(phone_number=pv.phone_number)

        return Response(
            {
                "detail": "Phone number verified successfully.",
                "verified": True,
                "session_id": str(pv.id),
                "phone_number": f"+91-XXXXXX{pv.phone_number[-4:]}",
            }
        )


class PhoneVerificationStatusView(APIView):
    """GET — returns the latest phone verification session for the user."""

    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def get(self, request: Request) -> Response:
        current_phone = _normalize_indian_phone(getattr(request.user, "phone_number", None))
        verified_for_profile = False
        matched_verified = None
        if len(current_phone) == 10:
            matched_verified = (
                PhoneVerification.objects.filter(
                    user=request.user,
                    status=PhoneVerification.Status.VERIFIED,
                    phone_number=current_phone,
                )
                .order_by("-verified_at", "-created_at")
                .first()
            )
            verified_for_profile = matched_verified is not None

        pv = (
            PhoneVerification.objects.filter(user=request.user)
            .order_by("-created_at")
            .first()
        )
        if pv is None:
            return Response({"verified": verified_for_profile, "session": None})

        # Auto-expire if past expires_at
        if pv.status == PhoneVerification.Status.PENDING and pv.is_expired:
            pv.status = PhoneVerification.Status.EXPIRED
            pv.save(update_fields=["status"])

        session_row = matched_verified or pv
        return Response(
            {
                "verified": verified_for_profile,
                "session": {
                    "id": str(session_row.id),
                    "status": session_row.status,
                    "phone_masked": f"+91-XXXXXX{session_row.phone_number[-4:]}",
                    "verified_at": session_row.verified_at,
                    "expires_at": session_row.expires_at,
                },
            }
        )
