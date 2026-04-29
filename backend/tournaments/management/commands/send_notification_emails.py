from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from config.email_events import send_low_balance_alert_email, send_tournament_start_reminder_email
from tournaments.models import EmailEventLog, Registration, Tournament


class Command(BaseCommand):
    help = "Send tournament reminder emails and organizer low-balance alerts."

    def handle(self, *args, **options):
        self._send_tournament_reminders()
        self._send_low_balance_alerts()

    def _send_tournament_reminders(self):
        now = timezone.now()
        queryset = Tournament.objects.filter(
            status=Tournament.Status.OPEN,
            start_date__isnull=False,
            start_date__gt=now,
            start_date__lte=now + timedelta(hours=24),
        )
        reminder_candidates: list[dict] = []
        for tournament in queryset.iterator():
            hours_left = max(0, (tournament.start_date - now).total_seconds() / 3600)
            reminder_hours = 1 if hours_left <= 1 else 24
            event_key = f"tournament_start_reminder_{reminder_hours}h"

            registrations = (
                Registration.objects.filter(tournament=tournament)
                .select_related("team__captain")
                .all()
            )
            for registration in registrations:
                user = registration.team.captain
                if user is None:
                    continue
                reminder_candidates.append(
                    {
                        "user": user,
                        "user_id": user.id,
                        "tournament": tournament,
                        "tournament_id": tournament.id,
                        "event_key": event_key,
                        "reminder_hours": reminder_hours,
                    }
                )

        sent_count = 0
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
                for item in new_candidates:
                    send_tournament_start_reminder_email(
                        user=item["user"],
                        tournament=item["tournament"],
                        hours_left=item["reminder_hours"],
                    )
                sent_count = len(new_candidates)

        self.stdout.write(self.style.SUCCESS(f"Tournament reminder emails sent: {sent_count}"))

    def _send_low_balance_alerts(self):
        now = timezone.now()
        upcoming_window = now + timedelta(hours=48)
        organizers = {}

        tournaments = Tournament.objects.filter(
            status__in=[Tournament.Status.OPEN, Tournament.Status.ONGOING],
            start_date__isnull=False,
            start_date__lte=upcoming_window,
        ).select_related("organizer")

        for tournament in tournaments:
            organizer = tournament.organizer
            if organizer is None:
                continue
            organizers.setdefault(organizer.id, {"organizer": organizer, "required_amount": 0})
            organizers[organizer.id]["required_amount"] += tournament.prize_pool

        candidates: list[dict] = []
        today_key = timezone.localdate().strftime("%Y%m%d")

        for entry in organizers.values():
            organizer = entry["organizer"]
            required_amount = entry["required_amount"]
            if organizer.wallet_balance >= required_amount:
                continue

            candidates.append(
                {
                    "organizer": organizer,
                    "required_amount": required_amount,
                    "event_key": f"organizer_low_balance_{today_key}",
                }
            )

        sent_count = 0
        if candidates:
            user_ids = {item["organizer"].id for item in candidates}
            event_keys = {item["event_key"] for item in candidates}
            existing_keys = set(
                EmailEventLog.objects.filter(
                    user_id__in=user_ids,
                    tournament__isnull=True,
                    event_key__in=event_keys,
                ).values_list("user_id", "event_key")
            )

            new_candidates = [
                item
                for item in candidates
                if (item["organizer"].id, item["event_key"]) not in existing_keys
            ]
            if new_candidates:
                EmailEventLog.objects.bulk_create(
                    [
                        EmailEventLog(
                            user_id=item["organizer"].id,
                            tournament=None,
                            event_key=item["event_key"],
                        )
                        for item in new_candidates
                    ],
                    ignore_conflicts=True,
                )
                for item in new_candidates:
                    send_low_balance_alert_email(
                        organizer=item["organizer"],
                        required_amount=item["required_amount"],
                        current_balance=item["organizer"].wallet_balance,
                    )
                sent_count = len(new_candidates)

        self.stdout.write(self.style.SUCCESS(f"Low-balance alert emails sent: {sent_count}"))
