from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class WebPushSubscription(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="web_push_subscriptions")
    endpoint = models.CharField(max_length=500, unique=True)
    p256dh = models.TextField()
    auth = models.TextField()
    user_agent = models.CharField(max_length=300, blank=True, null=True)
    device_id = models.CharField(max_length=128, blank=True, null=True)
    expiration_time = models.DateTimeField(blank=True, null=True)
    is_active = models.BooleanField(default=True)
    failure_count = models.PositiveIntegerField(default=0)
    last_success_at = models.DateTimeField(blank=True, null=True)
    last_failure_at = models.DateTimeField(blank=True, null=True)
    last_error = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]
        indexes = [
            models.Index(fields=["user", "is_active"], name="webpush_sub_user_active_idx"),
            models.Index(fields=["is_active", "-updated_at"], name="webpush_sub_active_time_idx"),
            models.Index(fields=["device_id"], name="webpush_sub_device_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.endpoint[:48]}"


class WebPushDelivery(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        EXPIRED = "expired", "Expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    notification = models.ForeignKey(
        "tournaments.Notification",
        on_delete=models.CASCADE,
        related_name="web_push_deliveries",
    )
    subscription = models.ForeignKey(
        WebPushSubscription,
        on_delete=models.CASCADE,
        related_name="deliveries",
    )
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    attempts = models.PositiveSmallIntegerField(default=0)
    response_status = models.PositiveSmallIntegerField(blank=True, null=True)
    error_message = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(blank=True, null=True)
    failed_at = models.DateTimeField(blank=True, null=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["notification", "subscription"], name="unique_webpush_delivery"),
        ]
        indexes = [
            models.Index(fields=["status", "-created_at"], name="webpush_delivery_status_idx"),
            models.Index(fields=["notification", "status"], name="webpush_delivery_notif_idx"),
            models.Index(fields=["subscription", "-created_at"], name="webpush_delivery_sub_time_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.notification_id}:{self.subscription_id}:{self.status}"
