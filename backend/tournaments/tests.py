from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone

from accounts.models import User
from tournaments.models import Match, MatchSchedule, Notification, Tournament
from tournaments.scheduling import detect_tournament_schedule_conflicts, pop_next_upcoming_match
from tournaments.tasks import process_match_schedule_reminders


class MatchScheduleArchitectureTests(TestCase):
    def setUp(self):
        self.organizer = User.objects.create_user(
            email="organizer@example.com",
            username="organizer",
            password="StrongPass123!",
            role=User.Role.ORGANIZER,
        )
        self.tournament = Tournament.objects.create(
            organizer=self.organizer,
            title="Weekend Finals",
            game=Tournament.GameType.BGMI,
            status=Tournament.Status.OPEN,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
            start_date=timezone.now() + timedelta(days=2),
        )

    def test_next_upcoming_match_min_heap(self):
        now = timezone.now()
        m1 = Match.objects.create(tournament=self.tournament, match_number=1)
        m2 = Match.objects.create(tournament=self.tournament, match_number=2)
        MatchSchedule.objects.create(tournament=self.tournament, match=m2, scheduled_at=now + timedelta(hours=3))
        MatchSchedule.objects.create(tournament=self.tournament, match=m1, scheduled_at=now + timedelta(hours=1))

        next_schedule = pop_next_upcoming_match(tournament_id=self.tournament.id, now=now)
        self.assertIsNotNone(next_schedule)
        self.assertEqual(next_schedule.match.match_number, 1)

    def test_detect_overlapping_schedule_conflicts(self):
        now = timezone.now()
        m1 = Match.objects.create(tournament=self.tournament, match_number=1)
        m2 = Match.objects.create(tournament=self.tournament, match_number=2)
        MatchSchedule.objects.create(
            tournament=self.tournament,
            match=m1,
            scheduled_at=now + timedelta(hours=2),
            scheduled_end_at=now + timedelta(hours=4),
        )
        MatchSchedule.objects.create(
            tournament=self.tournament,
            match=m2,
            scheduled_at=now + timedelta(hours=3),
            scheduled_end_at=now + timedelta(hours=5),
        )

        conflicts = detect_tournament_schedule_conflicts(tournament_id=self.tournament.id, now=now, horizon_hours=48)
        self.assertEqual(len(conflicts), 1)
        self.assertEqual(conflicts[0].left_match_number, 1)
        self.assertEqual(conflicts[0].right_match_number, 2)

    @override_settings(CELERY_TASK_ALWAYS_EAGER=True)
    def test_priority_queue_reminder_marks_windows(self):
        now = timezone.now()
        match = Match.objects.create(tournament=self.tournament, match_number=1)
        schedule = MatchSchedule.objects.create(
            tournament=self.tournament,
            match=match,
            scheduled_at=now + timedelta(minutes=30),
        )

        result = process_match_schedule_reminders()
        schedule.refresh_from_db(fields=["reminder_sent_24h", "reminder_sent_1h"])
        self.assertTrue(schedule.reminder_sent_24h)
        self.assertTrue(schedule.reminder_sent_1h)
        self.assertGreaterEqual(result["sent_notifications"], 1)
        self.assertEqual(Notification.objects.filter(user=self.organizer).count(), 1)
