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
        sent_count = 0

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

                _, created = EmailEventLog.objects.get_or_create(
                    user=user,
                    tournament=tournament,
                    event_key=event_key,
                )
                if not created:
                    continue
                send_tournament_start_reminder_email(
                    user=user,
                    tournament=tournament,
                    hours_left=reminder_hours,
                )
                sent_count += 1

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

        sent_count = 0
        today_key = timezone.localdate().strftime("%Y%m%d")

        for entry in organizers.values():
            organizer = entry["organizer"]
            required_amount = entry["required_amount"]
            if organizer.wallet_balance >= required_amount:
                continue

            event_key = f"organizer_low_balance_{today_key}"
            _, created = EmailEventLog.objects.get_or_create(
                user=organizer,
                tournament=None,
                event_key=event_key,
            )
            if not created:
                continue

            send_low_balance_alert_email(
                organizer=organizer,
                required_amount=required_amount,
                current_balance=organizer.wallet_balance,
            )
            sent_count += 1

        self.stdout.write(self.style.SUCCESS(f"Low-balance alert emails sent: {sent_count}"))

