from __future__ import annotations

from django.core.management.base import BaseCommand

from accounts.models import User
from dashboards.read_models import (
    refresh_daily_finance_summaries,
    refresh_admin_finance_snapshot,
    refresh_organizer_dashboard_snapshot,
    refresh_player_dashboard_snapshot,
    refresh_tournament_leaderboard_snapshot,
    refresh_tournament_leaderboard_snapshots_bulk,
)
from tournaments.models import Tournament


class Command(BaseCommand):
    help = "Rebuild dashboard and leaderboard read-model snapshots."

    def add_arguments(self, parser):
        parser.add_argument("--user-id", dest="user_id", default="", help="Refresh one player snapshot by user UUID.")
        parser.add_argument(
            "--organizer-id",
            dest="organizer_id",
            default="",
            help="Refresh one organizer snapshot by organizer UUID.",
        )
        parser.add_argument(
            "--tournament-id",
            dest="tournament_id",
            default="",
            help="Refresh one tournament leaderboard snapshot by tournament UUID.",
        )
        parser.add_argument(
            "--finance-date-from",
            dest="finance_date_from",
            default="",
            help="Rebuild daily finance summaries from this date (YYYY-MM-DD).",
        )
        parser.add_argument(
            "--finance-date-to",
            dest="finance_date_to",
            default="",
            help="Rebuild daily finance summaries to this date (YYYY-MM-DD).",
        )

    def handle(self, *args, **options):
        user_id = str(options.get("user_id") or "").strip()
        organizer_id = str(options.get("organizer_id") or "").strip()
        tournament_id = str(options.get("tournament_id") or "").strip()
        finance_date_from = str(options.get("finance_date_from") or "").strip()
        finance_date_to = str(options.get("finance_date_to") or "").strip()

        if user_id:
            refresh_player_dashboard_snapshot(user_id)
            self.stdout.write(self.style.SUCCESS(f"Player snapshot refreshed: {user_id}"))
            return

        if organizer_id:
            refresh_organizer_dashboard_snapshot(organizer_id)
            self.stdout.write(self.style.SUCCESS(f"Organizer snapshot refreshed: {organizer_id}"))
            return

        if tournament_id:
            refresh_tournament_leaderboard_snapshot(tournament_id)
            self.stdout.write(self.style.SUCCESS(f"Tournament leaderboard snapshot refreshed: {tournament_id}"))
            return

        if finance_date_from and finance_date_to:
            rebuilt = refresh_daily_finance_summaries(finance_date_from, finance_date_to)
            self.stdout.write(
                self.style.SUCCESS(
                    f"Daily finance summaries refreshed for {rebuilt} day(s): {finance_date_from} -> {finance_date_to}"
                )
            )
            refresh_admin_finance_snapshot()
            self.stdout.write(self.style.SUCCESS("Admin finance snapshot refreshed from daily summary table."))
            return

        self.stdout.write("Refreshing player snapshots...")
        for user in User.objects.filter(role__in=[User.Role.PLAYER, User.Role.CAPTAIN]).only("id").iterator():
            refresh_player_dashboard_snapshot(user.id)

        self.stdout.write("Refreshing organizer snapshots...")
        for organizer in User.objects.filter(role=User.Role.ORGANIZER).only("id").iterator():
            refresh_organizer_dashboard_snapshot(organizer.id)

        self.stdout.write("Refreshing admin finance snapshot...")
        refresh_admin_finance_snapshot()

        self.stdout.write("Refreshing tournament leaderboard snapshots...")
        refreshed = refresh_tournament_leaderboard_snapshots_bulk(
            list(Tournament.objects.only("id").values_list("id", flat=True))
        )
        self.stdout.write(self.style.SUCCESS(f"Tournament leaderboard snapshots refreshed: {refreshed}"))

        self.stdout.write(self.style.SUCCESS("All snapshots rebuilt."))
