"""
Celery tasks for the live leaderboard pipeline.
"""
from __future__ import annotations

import logging
import heapq
import time
from datetime import timedelta

import msgpack
from asgiref.sync import async_to_sync
from celery import shared_task
from channels.layers import get_channel_layer
from django.db.models import Q
from django.utils import timezone

from push_notifications.services import queue_web_push_for_notifications

from .leaderboard import compute_delta
from .models import EmailEventLog, Match, MatchSchedule, Notification, Tournament

logger = logging.getLogger(__name__)

_CHANNEL_GROUP = "lb_{}"


@shared_task(
    name="tournaments.push_leaderboard_delta",
    bind=True,
    max_retries=3,
    default_retry_delay=2,
    ignore_result=True,
)
def push_leaderboard_delta(self, tournament_id: str) -> None:
    """
    Read the current ZSET state, compute delta vs last snapshot, and push
    a MessagePack binary frame to every connected Channels WebSocket client.
    """
    try:
        rows, changed = compute_delta(tournament_id)
        if not rows:
            return

        frame = msgpack.packb(
            {
                "type": "delta" if changed else "noop",
                "ts": int(time.time() * 1000),
                "rows": rows,
                "changed": changed,
            },
            use_bin_type=True,
        )

        channel_layer = get_channel_layer()
        group = _CHANNEL_GROUP.format(tournament_id)
        async_to_sync(channel_layer.group_send)(
            group,
            {"type": "leaderboard.delta", "payload": frame},
        )

    except Exception as exc:
        logger.exception("push_leaderboard_delta failed for tournament %s", tournament_id)
        raise self.retry(exc=exc)


@shared_task(
    name="tournaments.process_match_schedule_reminders",
    ignore_result=True,
)
def process_match_schedule_reminders() -> dict:
    """
    Priority-queue reminder processor.
    - 1h reminders are higher priority than 24h reminders.
    - Only scheduled/lobby matches are considered.
    """
    now = timezone.now()
    next_24h = now + timedelta(hours=24)
    next_1h = now + timedelta(hours=1)

    candidates = list(
        MatchSchedule.objects.select_related("match", "tournament", "tournament__organizer")
        .filter(
            scheduled_at__gt=now,
            scheduled_at__lte=next_24h,
            match__status__in=[Match.Status.SCHEDULED, Match.Status.LOBBY],
        )
        .filter(Q(reminder_sent_24h=False) | Q(reminder_sent_1h=False))
        .order_by("scheduled_at", "match__match_number")
    )

    queue: list[tuple] = []
    by_id = {str(item.id): item for item in candidates}
    for schedule in candidates:
        if not schedule.reminder_sent_1h and schedule.scheduled_at <= next_1h:
            heapq.heappush(queue, (schedule.scheduled_at, 0, str(schedule.id)))
        elif not schedule.reminder_sent_24h:
            heapq.heappush(queue, (schedule.scheduled_at, 1, str(schedule.id)))

    touched_24h_ids: set[str] = set()
    touched_1h_ids: set[str] = set()
    reminder_candidates: list[dict] = []

    while queue:
        _scheduled_at, priority, schedule_id = heapq.heappop(queue)
        schedule = by_id[schedule_id]
        organizer = schedule.tournament.organizer

        if priority == 0:
            touched_1h_ids.add(schedule_id)
            if not schedule.reminder_sent_24h:
                # Late-created schedules inside the 1h window should not keep waiting
                # for a 24h reminder that can never be sent.
                touched_24h_ids.add(schedule_id)
        else:
            touched_24h_ids.add(schedule_id)

        if organizer is None:
            continue

        reminder_hours = 1 if priority == 0 else 24
        reminder_candidates.append(
            {
                "user_id": organizer.id,
                "tournament_id": schedule.tournament_id,
                "event_key": f"match_reminder_{reminder_hours}h_{schedule.match_id}",
                "match_number": int(schedule.match.match_number),
                "tournament_title": str(schedule.tournament.title),
                "scheduled_at": schedule.scheduled_at,
                "reminder_hours": reminder_hours,
            }
        )

    sent_notifications = 0
    if reminder_candidates:
        user_ids = {item["user_id"] for item in reminder_candidates}
        tournament_ids = {item["tournament_id"] for item in reminder_candidates}
        event_keys = {item["event_key"] for item in reminder_candidates}
        existing_keys = set(
            EmailEventLog.objects.filter(
                user_id__in=user_ids,
                tournament_id__in=tournament_ids,
                event_key__in=event_keys,
            ).values_list("user_id", "tournament_id", "event_key")
        )

        new_candidates = [
            item
            for item in reminder_candidates
            if (item["user_id"], item["tournament_id"], item["event_key"]) not in existing_keys
        ]
        if new_candidates:
            EmailEventLog.objects.bulk_create(
                [
                    EmailEventLog(
                        user_id=item["user_id"],
                        tournament_id=item["tournament_id"],
                        event_key=item["event_key"],
                    )
                    for item in new_candidates
                ],
                ignore_conflicts=True,
            )

            created_notifications = Notification.objects.bulk_create(
                [
                    Notification(
                        user_id=item["user_id"],
                        type=Notification.Kind.TOURNAMENT,
                        category=Notification.Category.TOURNAMENT_START,
                        title=f"Match {item['match_number']} starts in {item['reminder_hours']}h",
                        message=(
                            f"{item['tournament_title']} match {item['match_number']} "
                            f"is scheduled at {timezone.localtime(item['scheduled_at']).strftime('%d %b %Y, %I:%M %p')}."
                        ),
                        action_url="/dashboard/tournaments",
                        metadata={
                            "tournament_id": str(item["tournament_id"]),
                            "match_number": item["match_number"],
                            "scheduled_at": item["scheduled_at"].isoformat(),
                            "reminder_hours": item["reminder_hours"],
                        },
                    )
                    for item in new_candidates
                ]
            )
            queue_web_push_for_notifications(created_notifications)
            sent_notifications = len(new_candidates)

    if touched_24h_ids:
        MatchSchedule.objects.filter(id__in=touched_24h_ids).update(reminder_sent_24h=True)
    if touched_1h_ids:
        MatchSchedule.objects.filter(id__in=touched_1h_ids).update(reminder_sent_1h=True)

    return {
        "scheduled_candidates": len(candidates),
        "queue_size": len(touched_24h_ids | touched_1h_ids),
        "sent_notifications": sent_notifications,
    }


@shared_task(
    name="tournaments.mark_overdue_open_tournaments",
    ignore_result=True,
)
def mark_overdue_open_tournaments() -> int:
    """
    Mark OPEN tournaments as ONGOING once their start_date has passed.
    """
    now = timezone.now()
    return Tournament.objects.filter(
        status=Tournament.Status.OPEN,
        start_date__isnull=False,
        start_date__lt=now,
    ).update(status=Tournament.Status.ONGOING)
