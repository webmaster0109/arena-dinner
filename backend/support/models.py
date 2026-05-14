from __future__ import annotations

from datetime import timedelta
import uuid

from django.conf import settings
from django.core.validators import MaxLengthValidator
from django.db import models
from django.utils import timezone


class SupportTicket(models.Model):
    class Category(models.TextChoices):
        PAYMENT_NOT_CREDITED = "payment_not_credited", "Payment Deducted but Not Credited"
        WITHDRAWAL_NOT_RECEIVED = "withdrawal_not_received", "Withdrawal Processed but Not Received"
        TOURNAMENT_ENTRY_ISSUE = "tournament_entry_issue", "Tournament Entry Paid but Unable to Join"

    class Priority(models.TextChoices):
        HIGH = "high", "High"
        MEDIUM = "medium", "Medium"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        IN_REVIEW = "in_review", "In Progress"
        RESOLVED = "resolved", "Resolved"
        CLOSED = "closed", "Closed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket_number = models.CharField(max_length=24, unique=True, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="support_tickets",
    )
    assigned_agent = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_support_tickets",
    )
    category = models.CharField(max_length=48, choices=Category.choices)
    priority = models.CharField(max_length=16, choices=Priority.choices)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.OPEN)
    subject = models.CharField(max_length=180)
    description = models.TextField(validators=[MaxLengthValidator(500)])
    details = models.JSONField(default=dict, blank=True)
    reference_key = models.CharField(max_length=120, blank=True, null=True, db_index=True)
    sla_due_at = models.DateTimeField()
    sla_breach_notified_at = models.DateTimeField(blank=True, null=True)
    resolved_at = models.DateTimeField(blank=True, null=True)
    closed_at = models.DateTimeField(blank=True, null=True)
    reopened_until = models.DateTimeField(blank=True, null=True)
    last_player_reply_at = models.DateTimeField(blank=True, null=True)
    last_agent_reply_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "status", "created_at"], name="sup_ticket_user_status_idx"),
            models.Index(fields=["status", "sla_due_at"], name="sup_ticket_sla_idx"),
        ]

    def __str__(self):
        return self.ticket_number

    @classmethod
    def sla_hours_for_category(cls, category: str) -> int:
        if category == cls.Category.WITHDRAWAL_NOT_RECEIVED:
            return 48
        if category == cls.Category.TOURNAMENT_ENTRY_ISSUE:
            return 4
        return 24

    @classmethod
    def priority_for_category(cls, category: str) -> str:
        if category == cls.Category.TOURNAMENT_ENTRY_ISSUE:
            return cls.Priority.MEDIUM
        return cls.Priority.HIGH

    @property
    def is_reopen_allowed(self) -> bool:
        return bool(
            self.status == self.Status.RESOLVED
            and self.reopened_until
            and timezone.now() <= self.reopened_until
        )

    @property
    def is_sla_breached(self) -> bool:
        if self.status in {self.Status.RESOLVED, self.Status.CLOSED}:
            return False
        return timezone.now() > self.sla_due_at

    def save(self, *args, **kwargs):
        if not self.ticket_number:
            self.ticket_number = self._build_ticket_number()
        super().save(*args, **kwargs)

    @classmethod
    def _build_ticket_number(cls) -> str:
        date_part = timezone.now().strftime("%y%m%d")
        suffix = uuid.uuid4().hex[:6].upper()
        return f"TKT-{date_part}-{suffix}"

    def reset_sla_window(self):
        now = timezone.now()
        self.sla_due_at = now + timedelta(hours=self.sla_hours_for_category(self.category))
        self.sla_breach_notified_at = None


class ContactSubmission(models.Model):
    class DeliveryStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120)
    email = models.EmailField()
    phone_number = models.CharField(max_length=20, blank=True, null=True)
    subject = models.CharField(max_length=180)
    message = models.TextField(validators=[MaxLengthValidator(2000)])
    source_ip = models.GenericIPAddressField(blank=True, null=True)
    user_agent = models.CharField(max_length=300, blank=True, null=True)
    metadata = models.JSONField(default=dict, blank=True)
    delivery_status = models.CharField(
        max_length=16,
        choices=DeliveryStatus.choices,
        default=DeliveryStatus.PENDING,
    )
    delivery_attempts = models.PositiveSmallIntegerField(default=0)
    sent_at = models.DateTimeField(blank=True, null=True)
    last_attempt_at = models.DateTimeField(blank=True, null=True)
    last_error = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["delivery_status", "created_at"], name="contact_status_date_idx"),
            models.Index(fields=["email", "created_at"], name="contact_email_date_idx"),
        ]

    def __str__(self):
        return f"{self.email}:{self.subject}"


class TicketMessage(models.Model):
    class SenderRole(models.TextChoices):
        PLAYER = "player", "Player"
        AGENT = "agent", "Support Agent"
        SYSTEM = "system", "System"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket = models.ForeignKey(
        SupportTicket,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_messages",
    )
    sender_role = models.CharField(max_length=16, choices=SenderRole.choices)
    message = models.TextField(validators=[MaxLengthValidator(1000)], blank=True)
    is_internal = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.ticket_id}:{self.sender_role}"


class TicketAttachment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket = models.ForeignKey(
        SupportTicket,
        on_delete=models.CASCADE,
        related_name="attachments",
    )
    message = models.ForeignKey(
        TicketMessage,
        on_delete=models.CASCADE,
        related_name="attachments",
        null=True,
        blank=True,
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_attachments",
    )
    file_url = models.URLField()
    file_name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=128)
    size_bytes = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return self.file_name


class TicketStatusEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket = models.ForeignKey(
        SupportTicket,
        on_delete=models.CASCADE,
        related_name="status_events",
    )
    from_status = models.CharField(max_length=16, choices=SupportTicket.Status.choices, blank=True, null=True)
    to_status = models.CharField(max_length=16, choices=SupportTicket.Status.choices)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_status_events",
    )
    note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.ticket_id}:{self.from_status}->{self.to_status}"
