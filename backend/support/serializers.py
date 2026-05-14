from __future__ import annotations

from datetime import timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import urlparse
import re

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from accounts.models import User

from .models import ContactSubmission, SupportTicket, TicketAttachment, TicketMessage, TicketStatusEvent


CATEGORY_DETAILS_REQUIREMENTS = {
    SupportTicket.Category.PAYMENT_NOT_CREDITED: [
        "transaction_id",
        "bank_name",
        "amount",
        "transaction_time",
        "instrument_last4",
    ],
    SupportTicket.Category.WITHDRAWAL_NOT_RECEIVED: [
        "withdrawal_id",
        "amount",
        "bank_last4",
        "ifsc",
        "transaction_time",
        "expected_arrival_date",
    ],
    SupportTicket.Category.TOURNAMENT_ENTRY_ISSUE: [
        "tournament_identifier",
        "payment_reference_id",
        "amount",
        "transaction_time",
    ],
}


def normalize_reference(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = str(value).strip().upper()
    if not normalized:
        return None
    return normalized.replace(" ", "")


def extract_reference(category: str, details: dict[str, Any]) -> str | None:
    if category == SupportTicket.Category.PAYMENT_NOT_CREDITED:
        return normalize_reference(details.get("transaction_id"))
    if category == SupportTicket.Category.WITHDRAWAL_NOT_RECEIVED:
        return normalize_reference(details.get("withdrawal_id"))
    if category == SupportTicket.Category.TOURNAMENT_ENTRY_ISSUE:
        return normalize_reference(details.get("payment_reference_id"))
    return None


def infer_sender_role(user: User) -> str:
    if user.role in {User.Role.ADMIN, User.Role.ORGANIZER}:
        return TicketMessage.SenderRole.AGENT
    return TicketMessage.SenderRole.PLAYER


class TicketAttachmentInputSerializer(serializers.Serializer):
    file_url = serializers.URLField()
    file_name = serializers.CharField(max_length=255)
    content_type = serializers.CharField(max_length=128)
    size_bytes = serializers.IntegerField(min_value=1, max_value=5 * 1024 * 1024)

    def validate_file_url(self, value: str):
        host = (urlparse(value).netloc or "").lower()
        if "imagekit" not in host:
            raise serializers.ValidationError("Attachment URL must be served from ImageKit.")
        return value


class TicketAttachmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = TicketAttachment
        fields = [
            "id",
            "file_url",
            "file_name",
            "content_type",
            "size_bytes",
            "created_at",
        ]


class TicketMessageSerializer(serializers.ModelSerializer):
    sender_id = serializers.UUIDField(read_only=True)
    sender_username = serializers.CharField(source="sender.username", read_only=True, allow_null=True)
    sender_avatar_url = serializers.URLField(source="sender.avatar_url", read_only=True, allow_null=True)
    attachments = TicketAttachmentSerializer(many=True, read_only=True)

    class Meta:
        model = TicketMessage
        fields = [
            "id",
            "sender_id",
            "sender_username",
            "sender_avatar_url",
            "sender_role",
            "message",
            "is_internal",
            "attachments",
            "created_at",
        ]


class TicketStatusEventSerializer(serializers.ModelSerializer):
    changed_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    changed_by_username = serializers.CharField(source="changed_by.username", read_only=True, allow_null=True)

    class Meta:
        model = TicketStatusEvent
        fields = [
            "id",
            "from_status",
            "to_status",
            "changed_by_id",
            "changed_by_username",
            "note",
            "created_at",
        ]


class SupportTicketListSerializer(serializers.ModelSerializer):
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    priority_label = serializers.CharField(source="get_priority_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    is_reopen_allowed = serializers.BooleanField(read_only=True)
    is_sla_breached = serializers.BooleanField(read_only=True)
    estimated_resolution_hours = serializers.SerializerMethodField()
    user_name = serializers.CharField(source="user.username", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)

    class Meta:
        model = SupportTicket
        fields = [
            "id",
            "ticket_number",
            "user_name",
            "user_email",
            "category",
            "category_label",
            "priority",
            "priority_label",
            "status",
            "status_label",
            "subject",
            "created_at",
            "updated_at",
            "sla_due_at",
            "estimated_resolution_hours",
            "is_reopen_allowed",
            "is_sla_breached",
        ]

    def get_estimated_resolution_hours(self, obj: SupportTicket) -> int:
        return SupportTicket.sla_hours_for_category(obj.category)


class SupportTicketDetailSerializer(SupportTicketListSerializer):
    user_id = serializers.UUIDField(read_only=True)
    user_name = serializers.CharField(source="user.username", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_phone = serializers.CharField(source="user.phone_number", read_only=True, allow_null=True)
    assigned_agent_id = serializers.UUIDField(read_only=True, allow_null=True)
    assigned_agent_username = serializers.CharField(source="assigned_agent.username", read_only=True, allow_null=True)
    details = serializers.JSONField(read_only=True)
    description = serializers.CharField(read_only=True)
    attachments = TicketAttachmentSerializer(many=True, read_only=True)
    messages = TicketMessageSerializer(many=True, read_only=True)
    status_timeline = TicketStatusEventSerializer(source="status_events", many=True, read_only=True)

    class Meta(SupportTicketListSerializer.Meta):
        fields = SupportTicketListSerializer.Meta.fields + [
            "user_id",
            "user_name",
            "user_email",
            "user_phone",
            "assigned_agent_id",
            "assigned_agent_username",
            "description",
            "details",
            "attachments",
            "messages",
            "status_timeline",
            "resolved_at",
            "closed_at",
            "reopened_until",
            "last_player_reply_at",
            "last_agent_reply_at",
        ]


PHONE_PATTERN = re.compile(r"^[+]?[0-9][0-9\s\-()]{6,19}$")


class ContactSubmissionCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContactSubmission
        fields = [
            "name",
            "email",
            "phone_number",
            "subject",
            "message",
        ]

    def validate_name(self, value: str):
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise serializers.ValidationError("Name must be at least 2 characters.")
        return cleaned

    def validate_phone_number(self, value: str | None):
        cleaned = str(value or "").strip()
        if not cleaned:
            return None
        if not PHONE_PATTERN.match(cleaned):
            raise serializers.ValidationError("Enter a valid phone number.")
        return cleaned

    def validate_subject(self, value: str):
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise serializers.ValidationError("Subject must be at least 5 characters.")
        return cleaned

    def validate_message(self, value: str):
        cleaned = value.strip()
        if len(cleaned) < 20:
            raise serializers.ValidationError("Message must be at least 20 characters.")
        return cleaned

    def create(self, validated_data):
        request = self.context.get("request")
        metadata = validated_data.pop("metadata", {}) or {}
        return ContactSubmission.objects.create(
            **validated_data,
            source_ip=self.context.get("source_ip"),
            user_agent=(request.META.get("HTTP_USER_AGENT", "")[:300] if request else ""),
            metadata=metadata,
        )


class SupportTicketCreateSerializer(serializers.Serializer):
    category = serializers.ChoiceField(choices=SupportTicket.Category.choices)
    subject = serializers.CharField(max_length=180, required=False, allow_blank=True)
    description = serializers.CharField(max_length=500)
    details = serializers.DictField(child=serializers.JSONField(), required=True)
    attachments = TicketAttachmentInputSerializer(many=True, required=False)

    def validate_details(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("details must be a JSON object.")
        return value

    def validate(self, attrs):
        user: User = self.context["request"].user
        category = attrs["category"]
        details = attrs.get("details") or {}
        required_fields = CATEGORY_DETAILS_REQUIREMENTS.get(category, [])
        missing = [field for field in required_fields if str(details.get(field, "")).strip() == ""]
        if missing:
            raise serializers.ValidationError(
                {
                    "details": (
                        f"Missing required fields for selected category: {', '.join(missing)}."
                    )
                }
            )

        amount_raw = details.get("amount")
        try:
            amount = Decimal(str(amount_raw))
        except (InvalidOperation, TypeError, ValueError) as exc:
            raise serializers.ValidationError({"details": "amount must be a valid number."}) from exc
        if amount <= 0:
            raise serializers.ValidationError({"details": "amount must be greater than 0."})

        start_of_day = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
        if SupportTicket.objects.filter(user=user, created_at__gte=start_of_day).count() >= 3:
            raise serializers.ValidationError(
                {"detail": "Daily ticket limit reached. You can create up to 3 tickets per day."}
            )

        reference_key = extract_reference(category, details)
        if reference_key and SupportTicket.objects.filter(
            user=user,
            reference_key=reference_key,
            status__in=[SupportTicket.Status.OPEN, SupportTicket.Status.IN_REVIEW],
        ).exists():
            raise serializers.ValidationError(
                {
                    "detail": (
                        "A similar open ticket already exists for this transaction/reference ID."
                    )
                }
            )

        attrs["reference_key"] = reference_key
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        user: User = self.context["request"].user
        category = validated_data["category"]
        details = validated_data["details"]
        description = validated_data["description"].strip()
        now = timezone.now()
        subject = validated_data.get("subject", "").strip() or dict(
            SupportTicket.Category.choices
        )[category]

        ticket = SupportTicket(
            user=user,
            category=category,
            priority=SupportTicket.priority_for_category(category),
            status=SupportTicket.Status.OPEN,
            subject=subject,
            description=description,
            details=details,
            reference_key=validated_data.get("reference_key"),
            last_player_reply_at=now,
        )
        ticket.reset_sla_window()
        ticket.save()

        initial_message = TicketMessage.objects.create(
            ticket=ticket,
            sender=user,
            sender_role=TicketMessage.SenderRole.PLAYER,
            message=description,
        )

        TicketStatusEvent.objects.create(
            ticket=ticket,
            from_status=None,
            to_status=SupportTicket.Status.OPEN,
            changed_by=user,
            note="Ticket created",
        )

        attachments = validated_data.get("attachments", [])
        if attachments:
            TicketAttachment.objects.bulk_create(
                [
                    TicketAttachment(
                        ticket=ticket,
                        message=initial_message,
                        uploaded_by=user,
                        file_url=attachment["file_url"],
                        file_name=attachment["file_name"],
                        content_type=attachment["content_type"],
                        size_bytes=attachment["size_bytes"],
                    )
                    for attachment in attachments
                ]
            )

        return ticket


class TicketMessageCreateSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    attachments = TicketAttachmentInputSerializer(many=True, required=False)

    def validate(self, attrs):
        message = str(attrs.get("message") or "").strip()
        attachments = attrs.get("attachments") or []
        if not message and not attachments:
            raise serializers.ValidationError("message or attachments is required.")
        attrs["message"] = message
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        ticket: SupportTicket = self.context["ticket"]
        user: User = self.context["request"].user
        sender_role = infer_sender_role(user)
        now = timezone.now()

        message = TicketMessage.objects.create(
            ticket=ticket,
            sender=user,
            sender_role=sender_role,
            message=validated_data.get("message", ""),
            is_internal=False,
        )

        attachments = validated_data.get("attachments", [])
        if attachments:
            TicketAttachment.objects.bulk_create(
                [
                    TicketAttachment(
                        ticket=ticket,
                        message=message,
                        uploaded_by=user,
                        file_url=attachment["file_url"],
                        file_name=attachment["file_name"],
                        content_type=attachment["content_type"],
                        size_bytes=attachment["size_bytes"],
                    )
                    for attachment in attachments
                ]
            )

        if sender_role == TicketMessage.SenderRole.PLAYER:
            ticket.last_player_reply_at = now
            if ticket.status == SupportTicket.Status.OPEN:
                ticket.reset_sla_window()
        else:
            ticket.last_agent_reply_at = now

        ticket.save(update_fields=["last_player_reply_at", "last_agent_reply_at", "sla_due_at", "sla_breach_notified_at", "updated_at"])
        return message


class TicketReopenSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=500, required=False, allow_blank=True)

    @transaction.atomic
    def save(self, **kwargs):
        ticket: SupportTicket = self.context["ticket"]
        user: User = self.context["request"].user
        note = str(self.validated_data.get("message") or "").strip()
        now = timezone.now()

        previous_status = ticket.status
        ticket.status = SupportTicket.Status.OPEN
        ticket.resolved_at = None
        ticket.closed_at = None
        ticket.reopened_until = None
        ticket.last_player_reply_at = now
        ticket.reset_sla_window()
        ticket.save(
            update_fields=[
                "status",
                "resolved_at",
                "closed_at",
                "reopened_until",
                "last_player_reply_at",
                "sla_due_at",
                "sla_breach_notified_at",
                "updated_at",
            ]
        )

        TicketStatusEvent.objects.create(
            ticket=ticket,
            from_status=previous_status,
            to_status=ticket.status,
            changed_by=user,
            note="Ticket reopened by player",
        )

        if note:
            TicketMessage.objects.create(
                ticket=ticket,
                sender=user,
                sender_role=TicketMessage.SenderRole.PLAYER,
                message=note,
            )

        return ticket


class TicketManageSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=SupportTicket.Status.choices, required=False)
    assigned_agent_id = serializers.UUIDField(required=False, allow_null=True)
    note = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate(self, attrs):
        ticket: SupportTicket = self.context["ticket"]
        next_status = attrs.get("status")
        if next_status:
            allowed = {
                SupportTicket.Status.OPEN: {
                    SupportTicket.Status.IN_REVIEW,
                    SupportTicket.Status.RESOLVED,
                    SupportTicket.Status.CLOSED,
                },
                SupportTicket.Status.IN_REVIEW: {
                    SupportTicket.Status.OPEN,
                    SupportTicket.Status.RESOLVED,
                    SupportTicket.Status.CLOSED,
                },
                SupportTicket.Status.RESOLVED: {
                    SupportTicket.Status.CLOSED,
                },
                SupportTicket.Status.CLOSED: set(),
            }
            if next_status != ticket.status and next_status not in allowed.get(ticket.status, set()):
                raise serializers.ValidationError(
                    {"status": f"Cannot move ticket from {ticket.status} to {next_status}."}
                )
        return attrs

    @transaction.atomic
    def save(self, **kwargs):
        ticket: SupportTicket = self.context["ticket"]
        actor: User = self.context["request"].user
        next_status = self.validated_data.get("status")
        assigned_agent_id = self.validated_data.get("assigned_agent_id", serializers.empty)
        note = str(self.validated_data.get("note") or "").strip()

        update_fields: list[str] = []
        previous_status = ticket.status

        if assigned_agent_id is not serializers.empty:
            if assigned_agent_id is None:
                ticket.assigned_agent = None
            else:
                assigned_agent = User.objects.filter(id=assigned_agent_id, role=User.Role.ADMIN).first()
                if assigned_agent is None:
                    raise serializers.ValidationError({"assigned_agent_id": "Admin user not found."})
                ticket.assigned_agent = assigned_agent
            update_fields.append("assigned_agent")

        if next_status and next_status != ticket.status:
            ticket.status = next_status
            update_fields.append("status")
            if next_status == SupportTicket.Status.RESOLVED:
                ticket.resolved_at = timezone.now()
                ticket.reopened_until = ticket.resolved_at + timedelta(hours=48)
                update_fields.extend(["resolved_at", "reopened_until"])
            elif next_status == SupportTicket.Status.CLOSED:
                ticket.closed_at = timezone.now()
                update_fields.append("closed_at")

            TicketStatusEvent.objects.create(
                ticket=ticket,
                from_status=previous_status,
                to_status=next_status,
                changed_by=actor,
                note=note or "",
            )

        if note:
            TicketMessage.objects.create(
                ticket=ticket,
                sender=actor,
                sender_role=TicketMessage.SenderRole.AGENT,
                message=note,
                is_internal=False,
            )

        if update_fields:
            ticket.save(update_fields=[*update_fields, "updated_at"])

        return ticket
