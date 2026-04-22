from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class KYCProfile(models.Model):
    """One KYC profile per user. Tracks identity verification state."""

    class Status(models.TextChoices):
        NOT_STARTED = "not_started", "Not Started"
        PAN_SUBMITTED = "pan_submitted", "PAN Submitted"
        PAN_VERIFIED = "pan_verified", "PAN Verified"
        PAN_FAILED = "pan_failed", "PAN Failed"
        AADHAAR_OTP_SENT = "aadhaar_otp_sent", "Aadhaar OTP Sent"
        AADHAAR_SUBMITTED = "aadhaar_submitted", "Aadhaar Submitted"
        AADHAAR_VERIFIED = "aadhaar_verified", "Aadhaar Verified"
        AADHAAR_FAILED = "aadhaar_failed", "Aadhaar Failed"
        UNDER_REVIEW = "under_review", "Under Admin Review"
        VERIFIED = "verified", "Fully Verified"
        REJECTED = "rejected", "Rejected"

    # PAN
    PAN_REGEX = r"^[A-Z]{5}[0-9]{4}[A-Z]$"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="kyc_profile",
    )
    status = models.CharField(
        max_length=24,
        choices=Status.choices,
        default=Status.NOT_STARTED,
        db_index=True,
    )

    # PAN verification
    pan_number = models.CharField(max_length=10, blank=True, null=True)
    pan_name = models.CharField(max_length=150, blank=True, null=True)
    pan_dob = models.CharField(max_length=20, blank=True, null=True)
    pan_verified_at = models.DateTimeField(blank=True, null=True)
    pan_cf_ref_id = models.CharField(max_length=120, blank=True, null=True)

    # Aadhaar verification
    aadhaar_number_last4 = models.CharField(max_length=4, blank=True, null=True)
    aadhaar_name = models.CharField(max_length=150, blank=True, null=True)
    aadhaar_dob = models.CharField(max_length=20, blank=True, null=True)
    aadhaar_address = models.TextField(blank=True, null=True)
    aadhaar_verified_at = models.DateTimeField(blank=True, null=True)
    aadhaar_cf_ref_id = models.CharField(max_length=120, blank=True, null=True)
    # Cashfree returns a ref_id after OTP generation; stored to validate verify step
    aadhaar_otp_ref_id = models.CharField(max_length=120, blank=True, null=True)

    # Admin review
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="kyc_reviews",
    )
    review_note = models.TextField(blank=True, null=True)
    reviewed_at = models.DateTimeField(blank=True, null=True)

    # Rejection
    rejection_reason = models.TextField(blank=True, null=True)
    rejected_at = models.DateTimeField(blank=True, null=True)

    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"KYC({self.user_id}) [{self.status}]"

    @property
    def is_verified(self) -> bool:
        return self.status == self.Status.VERIFIED

    @property
    def can_retry(self) -> bool:
        return self.status in {
            self.Status.NOT_STARTED,
            self.Status.PAN_FAILED,
            self.Status.AADHAAR_FAILED,
            self.Status.REJECTED,
        }


class PhoneVerification(models.Model):
    """
    Tracks phone OTP verification sessions for the KYC-off withdrawal flow.
    One active session per user at a time; expires after 10 minutes.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        VERIFIED = "verified", "Verified"
        EXPIRED = "expired", "Expired"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="phone_verifications",
    )
    phone_number = models.CharField(max_length=15)
    cf_ref_id = models.CharField(max_length=120, blank=True, null=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    attempts = models.PositiveSmallIntegerField(default=0)
    verified_at = models.DateTimeField(blank=True, null=True)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "status", "expires_at"])]

    @property
    def is_valid(self) -> bool:
        from django.utils import timezone
        return self.status == self.Status.VERIFIED and self.verified_at is not None

    @property
    def is_expired(self) -> bool:
        from django.utils import timezone
        return self.expires_at < timezone.now()


class KYCAuditLog(models.Model):
    """Immutable audit trail for every KYC status change."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kyc = models.ForeignKey(KYCProfile, on_delete=models.CASCADE, related_name="audit_logs")
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="kyc_audit_actions",
    )
    from_status = models.CharField(max_length=24, blank=True, null=True)
    to_status = models.CharField(max_length=24)
    note = models.CharField(max_length=500, blank=True, null=True)
    ip_address = models.GenericIPAddressField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
