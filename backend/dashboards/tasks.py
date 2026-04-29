from __future__ import annotations

import logging
from datetime import date, timedelta

from celery import shared_task
from django.utils import timezone

from config.observability import record_leaderboard_rebuild, timer
from .read_models import (
    refresh_daily_finance_summaries,
    refresh_daily_finance_summary,
    refresh_admin_finance_snapshot,
    refresh_organizer_dashboard_snapshot,
    refresh_player_dashboard_snapshot,
    refresh_tournament_leaderboard_snapshot,
)

logger = logging.getLogger(__name__)


@shared_task(name="dashboards.refresh_player_dashboard_snapshot", ignore_result=True)
def refresh_player_dashboard_snapshot_task(user_id: str) -> None:
    refresh_player_dashboard_snapshot(user_id)


@shared_task(name="dashboards.refresh_organizer_dashboard_snapshot", ignore_result=True)
def refresh_organizer_dashboard_snapshot_task(organizer_id: str) -> None:
    refresh_organizer_dashboard_snapshot(organizer_id)


@shared_task(name="dashboards.refresh_admin_finance_snapshot", ignore_result=True)
def refresh_admin_finance_snapshot_task() -> None:
    refresh_admin_finance_snapshot()


@shared_task(name="dashboards.refresh_daily_finance_summary", ignore_result=True)
def refresh_daily_finance_summary_task(summary_date_iso: str) -> None:
    refresh_daily_finance_summary(date.fromisoformat(summary_date_iso))


@shared_task(name="dashboards.refresh_recent_daily_finance_summaries", ignore_result=True)
def refresh_recent_daily_finance_summaries_task(days: int = 35) -> None:
    from_date = timezone.localdate() - timedelta(days=max(1, int(days)) - 1)
    refresh_daily_finance_summaries(from_date, timezone.localdate())


@shared_task(name="dashboards.refresh_tournament_leaderboard_snapshot", ignore_result=True)
def refresh_tournament_leaderboard_snapshot_task(tournament_id: str) -> None:
    with timer() as metric:
        refresh_tournament_leaderboard_snapshot(tournament_id)
    record_leaderboard_rebuild(metric["duration_ms"], tournament_id=str(tournament_id))


def queue_player_snapshot_refresh(user_id, *, countdown: float = 1.0) -> None:
    if not user_id:
        return
    try:
        refresh_player_dashboard_snapshot_task.apply_async((str(user_id),), countdown=countdown)
    except Exception:
        logger.exception("queue_player_snapshot_refresh failed for user=%s", user_id)


def queue_organizer_snapshot_refresh(organizer_id, *, countdown: float = 1.0) -> None:
    if not organizer_id:
        return
    try:
        refresh_organizer_dashboard_snapshot_task.apply_async((str(organizer_id),), countdown=countdown)
    except Exception:
        logger.exception("queue_organizer_snapshot_refresh failed for organizer=%s", organizer_id)


def queue_admin_finance_snapshot_refresh(*, countdown: float = 1.0) -> None:
    try:
        refresh_admin_finance_snapshot_task.apply_async(countdown=countdown)
    except Exception:
        logger.exception("queue_admin_finance_snapshot_refresh failed")


def queue_daily_finance_summary_refresh(summary_date, *, countdown: float = 1.0) -> None:
    if not summary_date:
        return
    try:
        refresh_daily_finance_summary_task.apply_async((str(summary_date),), countdown=countdown)
    except Exception:
        logger.exception("queue_daily_finance_summary_refresh failed for date=%s", summary_date)


def queue_tournament_leaderboard_snapshot_refresh(tournament_id, *, countdown: float = 1.0) -> None:
    if not tournament_id:
        return
    try:
        refresh_tournament_leaderboard_snapshot_task.apply_async((str(tournament_id),), countdown=countdown)
    except Exception:
        logger.exception(
            "queue_tournament_leaderboard_snapshot_refresh failed for tournament=%s",
            tournament_id,
        )
