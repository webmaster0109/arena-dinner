from __future__ import annotations

import heapq
from dataclasses import dataclass
from datetime import datetime, timedelta

from django.conf import settings
from django.utils import timezone

from .models import Match, MatchSchedule


@dataclass(slots=True)
class ScheduleConflict:
    left_schedule_id: str
    left_match_number: int
    right_schedule_id: str
    right_match_number: int
    starts_at: str


def _default_duration() -> timedelta:
    minutes = int(getattr(settings, "MATCH_DEFAULT_DURATION_MINUTES", 50) or 50)
    return timedelta(minutes=max(1, minutes))


def schedule_end(schedule: MatchSchedule) -> datetime:
    if schedule.scheduled_end_at:
        return schedule.scheduled_end_at
    return schedule.scheduled_at + _default_duration()


def get_upcoming_match_heap(*, tournament_id=None, limit: int = 200, now=None):
    now = now or timezone.now()
    queryset = MatchSchedule.objects.select_related("match", "tournament").filter(
        scheduled_at__gte=now,
        match__status__in=[Match.Status.SCHEDULED, Match.Status.LOBBY],
    )
    if tournament_id:
        queryset = queryset.filter(tournament_id=tournament_id)

    heap: list[tuple] = []
    for schedule in queryset.order_by("scheduled_at", "match__match_number")[: max(1, limit)]:
        heapq.heappush(heap, (schedule.scheduled_at, schedule.match.match_number, schedule))
    return heap


def pop_next_upcoming_match(*, tournament_id=None, now=None):
    heap = get_upcoming_match_heap(tournament_id=tournament_id, limit=1, now=now)
    if not heap:
        return None
    return heapq.heappop(heap)[2]


def detect_tournament_schedule_conflicts(*, tournament_id, now=None, horizon_hours: int = 168):
    now = now or timezone.now()
    window_end = now + timedelta(hours=max(1, int(horizon_hours)))
    schedules = list(
        MatchSchedule.objects.select_related("match")
        .filter(
            tournament_id=tournament_id,
            scheduled_at__gte=now,
            scheduled_at__lte=window_end,
            match__status__in=[Match.Status.SCHEDULED, Match.Status.LOBBY, Match.Status.IN_PROGRESS],
        )
        .order_by("scheduled_at", "match__match_number")
    )
    if len(schedules) < 2:
        return []

    conflicts: list[ScheduleConflict] = []
    active = schedules[0]
    active_end = schedule_end(active)
    for schedule in schedules[1:]:
        current_start = schedule.scheduled_at
        current_end = schedule_end(schedule)
        if current_start < active_end:
            conflicts.append(
                ScheduleConflict(
                    left_schedule_id=str(active.id),
                    left_match_number=int(active.match.match_number),
                    right_schedule_id=str(schedule.id),
                    right_match_number=int(schedule.match.match_number),
                    starts_at=current_start.isoformat(),
                )
            )
            if current_end > active_end:
                active = schedule
                active_end = current_end
            continue

        active = schedule
        active_end = current_end
    return conflicts
