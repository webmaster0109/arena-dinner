from __future__ import annotations

from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from tournaments.models import MatchResult, Registration, Team, TeamMember, Tournament, Transaction, WithdrawalRequest

from .tasks import (
    queue_admin_finance_snapshot_refresh,
    queue_daily_finance_summary_refresh,
    queue_organizer_snapshot_refresh,
    queue_player_snapshot_refresh,
    queue_tournament_leaderboard_snapshot_refresh,
)


def _queue_team_related_player_snapshots(team_id) -> None:
    if not team_id:
        return

    captain_id = Team.objects.filter(id=team_id).values_list("captain_id", flat=True).first()
    if captain_id:
        queue_player_snapshot_refresh(captain_id, countdown=1.0)

    member_ids = TeamMember.objects.filter(team_id=team_id).values_list("user_id", flat=True)
    for member_id in set(member_ids):
        queue_player_snapshot_refresh(member_id, countdown=1.0)


@receiver(post_save, sender=Registration)
@receiver(post_delete, sender=Registration)
def on_registration_write(sender, instance: Registration, **kwargs):
    queue_tournament_leaderboard_snapshot_refresh(instance.tournament_id, countdown=1.0)
    _queue_team_related_player_snapshots(instance.team_id)
    organizer_id = Tournament.objects.filter(id=instance.tournament_id).values_list("organizer_id", flat=True).first()
    if organizer_id:
        queue_organizer_snapshot_refresh(organizer_id, countdown=1.0)


@receiver(post_save, sender=Transaction)
@receiver(post_delete, sender=Transaction)
def on_transaction_write(sender, instance: Transaction, **kwargs):
    queue_player_snapshot_refresh(instance.user_id, countdown=1.0)
    queue_daily_finance_summary_refresh(instance.created_at.date(), countdown=1.0)
    queue_admin_finance_snapshot_refresh(countdown=1.0)
    if instance.tournament_id:
        organizer_id = (
            Tournament.objects.filter(id=instance.tournament_id)
            .values_list("organizer_id", flat=True)
            .first()
        )
        if organizer_id:
            queue_organizer_snapshot_refresh(organizer_id, countdown=1.0)


@receiver(post_save, sender=WithdrawalRequest)
@receiver(post_delete, sender=WithdrawalRequest)
def on_withdrawal_write(sender, instance: WithdrawalRequest, **kwargs):
    queue_player_snapshot_refresh(instance.user_id, countdown=1.0)


@receiver(post_save, sender=MatchResult)
@receiver(post_delete, sender=MatchResult)
def on_match_result_write(sender, instance: MatchResult, **kwargs):
    queue_tournament_leaderboard_snapshot_refresh(instance.match.tournament_id, countdown=1.0)
    organizer_id = (
        Tournament.objects.filter(id=instance.match.tournament_id)
        .values_list("organizer_id", flat=True)
        .first()
    )
    if organizer_id:
        queue_organizer_snapshot_refresh(organizer_id, countdown=1.0)


@receiver(post_save, sender=Tournament)
def on_tournament_write(sender, instance: Tournament, **kwargs):
    queue_organizer_snapshot_refresh(instance.organizer_id, countdown=1.0)


@receiver(post_save, sender=TeamMember)
@receiver(post_delete, sender=TeamMember)
def on_team_member_write(sender, instance: TeamMember, **kwargs):
    _queue_team_related_player_snapshots(instance.team_id)


@receiver(post_save, sender=Team)
@receiver(post_delete, sender=Team)
def on_team_write(sender, instance: Team, **kwargs):
    queue_player_snapshot_refresh(instance.captain_id, countdown=1.0)
