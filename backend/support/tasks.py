from __future__ import annotations

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone

from config.email_events import send_support_ticket_update_email
from tournaments.models import Notification

from .models import SupportTicket, TicketStatusEvent

try:
    from celery import shared_task
except Exception:  # noqa: BLE001
    def shared_task(*_args, **_kwargs):
        if _args and callable(_args[0]) and len(_args) == 1 and not _kwargs:
            func = _args[0]
            func.delay = func  # type: ignore[attr-defined]
            return func

        def decorator(func):
            func.delay = func  # type: ignore[attr-defined]
            return func

        return decorator


@shared_task
def send_support_ticket_update_email_task(*, ticket_id: str, to_user_id: str, subject: str, summary: str):
    User = get_user_model()
    ticket = (
        SupportTicket.objects.filter(id=ticket_id)
        .select_related("user", "assigned_agent")
        .first()
    )
    recipient = User.objects.filter(id=to_user_id).first()
    if not ticket or not recipient:
        return False
    return send_support_ticket_update_email(
        user=recipient,
        ticket=ticket,
        subject=subject,
        summary=summary,
    )


@shared_task
def auto_close_inactive_support_tickets():
    cutoff = timezone.now() - timedelta(days=7)
    queryset = SupportTicket.objects.filter(
        status__in=[SupportTicket.Status.OPEN, SupportTicket.Status.IN_REVIEW, SupportTicket.Status.RESOLVED],
        last_player_reply_at__isnull=False,
        last_player_reply_at__lt=cutoff,
    )

    closed_count = 0
    now = timezone.now()
    for ticket in queryset.iterator():
        previous_status = ticket.status
        ticket.status = SupportTicket.Status.CLOSED
        ticket.closed_at = now
        ticket.save(update_fields=["status", "closed_at", "updated_at"])
        TicketStatusEvent.objects.create(
            ticket=ticket,
            from_status=previous_status,
            to_status=SupportTicket.Status.CLOSED,
            changed_by=None,
            note="Auto-closed after 7 days without player response.",
        )
        Notification.objects.create(
            user=ticket.user,
            type=Notification.Kind.INFO,
            title=f"Ticket {ticket.ticket_number} auto-closed",
            message="Ticket closed due to inactivity. You can create a new ticket if the issue persists.",
        )
        closed_count += 1

    return closed_count


@shared_task
def notify_sla_breach_support_tickets():
    now = timezone.now()
    overdue = SupportTicket.objects.filter(
        status__in=[SupportTicket.Status.OPEN, SupportTicket.Status.IN_REVIEW],
        sla_due_at__lt=now,
        sla_breach_notified_at__isnull=True,
    ).select_related("user", "assigned_agent")

    count = 0
    for ticket in overdue.iterator():
        ticket.sla_breach_notified_at = now
        ticket.save(update_fields=["sla_breach_notified_at", "updated_at"])

        recipients = []
        if ticket.assigned_agent_id:
            recipients.append(ticket.assigned_agent)
        recipients.extend(get_user_model().objects.filter(role="admin").exclude(id=ticket.assigned_agent_id))
        notifications = [
            Notification(
                user=recipient,
                type=Notification.Kind.WARNING,
                title=f"SLA breached: {ticket.ticket_number}",
                message=f"Ticket exceeded SLA window ({ticket.get_category_display()}).",
            )
            for recipient in recipients
        ]
        if notifications:
            Notification.objects.bulk_create(notifications)

        count += 1

    return count
