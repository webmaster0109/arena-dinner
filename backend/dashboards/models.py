import uuid

from django.conf import settings
from django.db import models


class PlatformSetting(models.Model):
    website_name = models.CharField(max_length=120, default="ArenaDinner")
    website_logo = models.URLField(blank=True, null=True)
    favicon_icon = models.URLField(blank=True, null=True)
    support_email = models.EmailField(blank=True, null=True)
    maintenance_mode = models.BooleanField(default=False)
    registrations_enabled = models.BooleanField(default=True)
    tournaments_visible = models.BooleanField(default=True)
    gst_enabled = models.BooleanField(default=False)
    gst_percentage = models.DecimalField(max_digits=5, decimal_places=2, default=18)
    # KYC / withdrawal settings
    kyc_enabled = models.BooleanField(
        default=False,
        help_text=(
            "When ON players must complete PAN+Aadhaar KYC before withdrawing. "
            "When OFF players verify their phone number and request transfer to admin UPI."
        ),
    )
    withdrawal_admin_upi = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="Admin UPI ID shown to players when KYC mode is OFF (they transfer their request manually).",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Platform Setting"
        verbose_name_plural = "Platform Settings"

    @classmethod
    def singleton(cls):
        setting, _ = cls.objects.get_or_create(id=1)
        return setting


class CaptaincyRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="captaincy_requests",
    )
    requested_team_name = models.CharField(max_length=120)
    requested_team_tag = models.CharField(max_length=24, blank=True, null=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_captaincy_requests",
    )
    reviewed_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user"],
                condition=models.Q(status="pending"),
                name="unique_pending_captaincy_request_per_user",
            ),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.requested_team_name}:{self.status}"
