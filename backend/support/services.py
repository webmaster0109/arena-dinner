from __future__ import annotations

from typing import Iterable

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from accounts.models import User

from config.email_events import (
    send_contact_us_ack_email,
    send_contact_us_submission_email,
    send_support_ticket_update_email,
)
from dashboards.models import PlatformSetting
from push_notifications.services import queue_web_push_for_notifications
from tournaments.models import Notification

from .models import ContactSubmission, SupportTicket
from .serializers import SupportTicketListSerializer
from .tasks import send_contact_submission_email_task, send_support_ticket_update_email_task

try:
    from asgiref.sync import async_to_sync
    from channels.layers import get_channel_layer
except Exception:  # noqa: BLE001
    async_to_sync = None  # type: ignore[assignment]
    get_channel_layer = None  # type: ignore[assignment]


def notify_users(
    *,
    ticket: SupportTicket,
    title: str,
    message: str,
    notify_player: bool = True,
    notify_agent: bool = False,
):
    notifications = []
    if notify_player:
        notifications.append(
            Notification(
                user=ticket.user,
                type=Notification.Kind.INFO,
                category=Notification.Category.TICKET_REPLY,
                title=title,
                message=message,
                action_url="/dashboard/help-center",
                metadata={"ticket_id": str(ticket.id), "ticket_number": ticket.ticket_number},
            )
        )
    if notify_agent and ticket.assigned_agent_id:
        notifications.append(
            Notification(
                user=ticket.assigned_agent,
                type=Notification.Kind.INFO,
                category=Notification.Category.TICKET_REPLY,
                title=title,
                message=message,
                action_url="/admin/support",
                metadata={"ticket_id": str(ticket.id), "ticket_number": ticket.ticket_number},
            )
        )
    if notifications:
        created_notifications = Notification.objects.bulk_create(notifications)
        queue_web_push_for_notifications(created_notifications)


def notify_admins(*, title: str, message: str, exclude_user_id: str | None = None):
    admin_queryset = User.objects.filter(role=User.Role.ADMIN, is_active=True)
    if exclude_user_id:
        admin_queryset = admin_queryset.exclude(id=exclude_user_id)
    admins = list(admin_queryset)
    if not admins:
        return

    created_notifications = Notification.objects.bulk_create(
        [
            Notification(
                user=admin,
                type=Notification.Kind.INFO,
                category=Notification.Category.TICKET_REPLY,
                title=title,
                message=message,
                action_url="/admin/support",
            )
            for admin in admins
        ]
    )
    queue_web_push_for_notifications(created_notifications)


def queue_ticket_email(*, ticket: SupportTicket, to_user_id: str, subject: str, summary: str):
    try:
        send_support_ticket_update_email_task.delay(
            ticket_id=str(ticket.id),
            to_user_id=str(to_user_id),
            subject=subject,
            summary=summary,
        )
    except Exception:  # noqa: BLE001
        user = User.objects.filter(id=to_user_id, is_active=True).first()
        if user:
            send_support_ticket_update_email(
                user=user,
                ticket=ticket,
                subject=subject,
                summary=summary,
            )


def queue_admin_emails(*, ticket: SupportTicket, subject: str, summary: str, exclude_user_id: str | None = None):
    admin_queryset = User.objects.filter(role=User.Role.ADMIN, is_active=True).exclude(email__isnull=True).exclude(email__exact="")
    if exclude_user_id:
        admin_queryset = admin_queryset.exclude(id=exclude_user_id)
    for admin in admin_queryset.iterator():
        queue_ticket_email(
            ticket=ticket,
            to_user_id=str(admin.id),
            subject=subject,
            summary=summary,
        )


def broadcast_ticket_event(ticket: SupportTicket, event: str):
    if get_channel_layer is None or async_to_sync is None:
        return
    channel_layer = get_channel_layer()
    if channel_layer is None:
        return

    payload = {
        "event": event,
        "ticket": SupportTicketListSerializer(ticket).data,
    }
    groups = {f"support_user_{ticket.user_id}"}
    if ticket.assigned_agent_id:
        groups.add(f"support_user_{ticket.assigned_agent_id}")
    groups.add("support_admin")

    for group in groups:
        async_to_sync(channel_layer.group_send)(
            group,
            {
                "type": "support.event",
                "data": payload,
            },
        )


def on_ticket_created(ticket: SupportTicket):
    def _after_commit():
        notify_users(
            ticket=ticket,
            title=f"Ticket {ticket.ticket_number} created",
            message="Support received your request and will review it shortly.",
            notify_player=True,
            notify_agent=False,
        )
        notify_admins(
            title=f"New support ticket: {ticket.ticket_number}",
            message=f"{ticket.user.username} raised a new ticket in {ticket.get_category_display()}.",
        )
        queue_ticket_email(
            ticket=ticket,
            to_user_id=str(ticket.user_id),
            subject=f"{ticket.ticket_number} received",
            summary="Your support request has been received.",
        )
        queue_admin_emails(
            ticket=ticket,
            subject=f"New ticket {ticket.ticket_number}",
            summary=f"Player {ticket.user.username} created a support ticket.",
        )
        broadcast_ticket_event(ticket, "ticket_created")

    transaction.on_commit(_after_commit)


def on_ticket_updated(
    ticket: SupportTicket,
    *,
    event: str,
    player_message: str,
    agent_message: str | None = None,
    notify_player: bool = True,
    notify_admin_users: bool = False,
):
    def _after_commit():
        notify_users(
            ticket=ticket,
            title=f"Ticket {ticket.ticket_number} updated",
            message=player_message,
            notify_player=notify_player,
            notify_agent=bool(agent_message),
        )
        if notify_player:
            queue_ticket_email(
                ticket=ticket,
                to_user_id=str(ticket.user_id),
                subject=f"{ticket.ticket_number} update",
                summary=player_message,
            )
        if agent_message and ticket.assigned_agent_id:
            queue_ticket_email(
                ticket=ticket,
                to_user_id=str(ticket.assigned_agent_id),
                subject=f"{ticket.ticket_number} action required",
                summary=agent_message,
            )
        if notify_admin_users:
            notify_admins_title = f"Ticket update: {ticket.ticket_number}"
            notify_admins_message = agent_message or "Player sent a new support message."
            notify_admins(
                title=notify_admins_title,
                message=notify_admins_message,
                exclude_user_id=str(ticket.user_id),
            )
            queue_admin_emails(
                ticket=ticket,
                subject=f"{ticket.ticket_number} player update",
                summary=notify_admins_message,
                exclude_user_id=str(ticket.user_id),
            )
        broadcast_ticket_event(ticket, event)

    transaction.on_commit(_after_commit)


def _normalized_emails(raw: str | Iterable[str] | None) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, str):
        values = raw.split(",")
    else:
        values = list(raw)
    normalized: list[str] = []
    for value in values:
        email = str(value or "").strip().lower()
        if email and email not in normalized:
            normalized.append(email)
    return normalized


def _contact_recipient_emails() -> list[str]:
    env_targets = _normalized_emails(getattr(settings, "CONTACT_US_RECIPIENTS", None))
    if env_targets:
        return env_targets

    fallback_setting = PlatformSetting.singleton().support_email
    setting_targets = _normalized_emails(fallback_setting)
    if setting_targets:
        return setting_targets

    smtp_fallback = _normalized_emails(
        [
            getattr(settings, "EMAIL_HOST_USER", ""),
            getattr(settings, "DEFAULT_FROM_EMAIL", ""),
        ]
    )
    return smtp_fallback


def process_contact_submission_delivery(submission: ContactSubmission) -> bool:
    if submission.delivery_status == ContactSubmission.DeliveryStatus.SENT:
        return True

    website_name = (PlatformSetting.singleton().website_name or "ArenaDinner").strip() or "ArenaDinner"
    recipients = _contact_recipient_emails()
    now = timezone.now()

    submission.delivery_attempts = int(submission.delivery_attempts or 0) + 1
    submission.last_attempt_at = now

    if not recipients:
        submission.delivery_status = ContactSubmission.DeliveryStatus.FAILED
        submission.last_error = "No contact recipient email configured."
        submission.save(
            update_fields=[
                "delivery_attempts",
                "last_attempt_at",
                "delivery_status",
                "last_error",
                "updated_at",
            ]
        )
        return False

    support_ok = send_contact_us_submission_email(
        to_emails=recipients,
        submission=submission,
        website_name=website_name,
    )
    ack_ok = send_contact_us_ack_email(
        submission=submission,
        website_name=website_name,
    )

    if support_ok and ack_ok:
        submission.delivery_status = ContactSubmission.DeliveryStatus.SENT
        submission.sent_at = now
        submission.last_error = None
        submission.save(
            update_fields=[
                "delivery_attempts",
                "last_attempt_at",
                "delivery_status",
                "sent_at",
                "last_error",
                "updated_at",
            ]
        )
        return True

    submission.delivery_status = ContactSubmission.DeliveryStatus.FAILED
    failed_parts: list[str] = []
    if not support_ok:
        failed_parts.append("support notification")
    if not ack_ok:
        failed_parts.append("user acknowledgement")
    submission.last_error = f"Failed email delivery: {', '.join(failed_parts)}."
    submission.save(
        update_fields=[
            "delivery_attempts",
            "last_attempt_at",
            "delivery_status",
            "last_error",
            "updated_at",
        ]
    )
    return False


def queue_contact_submission_delivery(submission: ContactSubmission):
    try:
        send_contact_submission_email_task.delay(submission_id=str(submission.id))
    except Exception:  # noqa: BLE001
        process_contact_submission_delivery(submission)
