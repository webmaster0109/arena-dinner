from __future__ import annotations

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone

from config.email_events import send_support_ticket_update_email
from push_notifications.services import queue_web_push_for_notifications
from tournaments.models import Notification

from .models import ContactSubmission, SupportTicket, TicketStatusEvent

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
def send_contact_submission_email_task(*, submission_id: str):
    from .services import process_contact_submission_delivery

    submission = ContactSubmission.objects.filter(id=submission_id).first()
    if submission is None:
        return False
    return process_contact_submission_delivery(submission)


@shared_task
def auto_close_inactive_support_tickets():
    cutoff = timezone.now() - timedelta(days=7)
    tickets = list(
        SupportTicket.objects.filter(
            status__in=[SupportTicket.Status.OPEN, SupportTicket.Status.IN_REVIEW, SupportTicket.Status.RESOLVED],
            last_player_reply_at__isnull=False,
            last_player_reply_at__lt=cutoff,
        ).only("id", "status", "user_id", "ticket_number", "closed_at", "updated_at")
    )
    now = timezone.now()
    if not tickets:
        return 0

    events: list[TicketStatusEvent] = []
    notifications: list[Notification] = []
    for ticket in tickets:
        previous_status = ticket.status
        ticket.status = SupportTicket.Status.CLOSED
        ticket.closed_at = now
        ticket.updated_at = now
        events.append(
            TicketStatusEvent(
                ticket_id=ticket.id,
                from_status=previous_status,
                to_status=SupportTicket.Status.CLOSED,
                changed_by=None,
                note="Auto-closed after 7 days without player response.",
            )
        )
        notifications.append(
            Notification(
                user_id=ticket.user_id,
                type=Notification.Kind.INFO,
                category=Notification.Category.TICKET_REPLY,
                title=f"Ticket {ticket.ticket_number} auto-closed",
                message="Ticket closed due to inactivity. You can create a new ticket if the issue persists.",
                action_url="/dashboard/help-center",
                metadata={"ticket_id": str(ticket.id), "ticket_number": ticket.ticket_number},
            )
        )

    SupportTicket.objects.bulk_update(tickets, ["status", "closed_at", "updated_at"])
    TicketStatusEvent.objects.bulk_create(events)
    created_notifications = Notification.objects.bulk_create(notifications)
    queue_web_push_for_notifications(created_notifications)
    return len(tickets)


@shared_task
def notify_sla_breach_support_tickets():
    now = timezone.now()
    overdue = list(
        SupportTicket.objects.filter(
            status__in=[SupportTicket.Status.OPEN, SupportTicket.Status.IN_REVIEW],
            sla_due_at__lt=now,
            sla_breach_notified_at__isnull=True,
        ).select_related("assigned_agent")
    )
    if not overdue:
        return 0

    admin_ids = list(get_user_model().objects.filter(role="admin").values_list("id", flat=True))

    notifications: list[Notification] = []
    for ticket in overdue:
        ticket.sla_breach_notified_at = now
        ticket.updated_at = now

        recipient_ids: set = set()
        if ticket.assigned_agent_id:
            recipient_ids.add(ticket.assigned_agent_id)
        recipient_ids.update(uid for uid in admin_ids if uid != ticket.assigned_agent_id)

        for recipient_id in recipient_ids:
            notifications.append(
                Notification(
                    user_id=recipient_id,
                    type=Notification.Kind.WARNING,
                    category=Notification.Category.TICKET_REPLY,
                    title=f"SLA breached: {ticket.ticket_number}",
                    message=f"Ticket exceeded SLA window ({ticket.get_category_display()}).",
                    action_url="/admin/support",
                    metadata={"ticket_id": str(ticket.id), "ticket_number": ticket.ticket_number},
                )
            )

    SupportTicket.objects.bulk_update(overdue, ["sla_breach_notified_at", "updated_at"])
    if notifications:
        created_notifications = Notification.objects.bulk_create(notifications)
        queue_web_push_for_notifications(created_notifications)

    return len(overdue)
