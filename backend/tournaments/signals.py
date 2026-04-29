from __future__ import annotations

import logging

from django.db.models.signals import post_save
from django.dispatch import receiver

from .notification_cache import invalidate_unread_cache

logger = logging.getLogger(__name__)


@receiver(post_save, sender="tournaments.Notification")
def on_notification_create(sender, instance, created, **kwargs):
    """Invalidate cached unread count whenever a new notification is written."""
    if created:
        invalidate_unread_cache(instance.user_id)


@receiver(post_save, sender="tournaments.MatchResult")
def on_match_result_save(sender, instance, **kwargs):
    """
    Update the Redis ZSET after every MatchResult save and queue a
    Celery task to push the delta to connected WebSocket clients.

    The task uses a 0.8 s countdown so that all per-team saves that arrive
    in the same organizer submit batch coalesce into a single push.
    """
    try:
        from .leaderboard import update_team_score
        from .tasks import push_leaderboard_delta

        tournament_id = str(instance.match.tournament_id)
        team_id = str(instance.team_id)

        try:
            team_name = instance.team.name
        except Exception:
            team_name = "Unknown"

        update_team_score(
            tournament_id=tournament_id,
            team_id=team_id,
            team_name=team_name,
            kills=instance.kills,
            placement_pts=instance.placement_points,
            kill_pts=instance.kill_points,
            total_pts=instance.total_points,
        )

        push_leaderboard_delta.apply_async((tournament_id,), countdown=0.8)

    except Exception:
        logger.exception("on_match_result_save failed — leaderboard push skipped")
