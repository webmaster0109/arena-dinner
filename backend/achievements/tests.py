from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from .models import DailyActivity, XPEvent
from .services import build_achievement_overview
from tournaments.models import Match, MatchResult, Team, Tenant, Tournament


class AchievementApiTests(TestCase):
    def setUp(self):
        self.User = get_user_model()
        self.client = APIClient()
        self.user = self.User.objects.create_user(
            email="player@example.com",
            username="player",
            password="pass-12345",
            role=self.User.Role.CAPTAIN,
            is_email_verified=True,
        )
        self.client.force_authenticate(self.user)

    def test_daily_check_in_is_idempotent(self):
        response = self.client.post(reverse("achievements-check-in"), {})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["checked_in"])

        second = self.client.post(reverse("achievements-check-in"), {})
        self.assertEqual(second.status_code, 200)
        self.assertFalse(second.data["checked_in"])
        self.assertEqual(DailyActivity.objects.filter(user=self.user).count(), 1)

    def test_daily_streak_unlocks_three_day_achievement(self):
        today = timezone.localdate()
        DailyActivity.objects.create(user=self.user, activity_date=today - timedelta(days=2), source="test")
        DailyActivity.objects.create(user=self.user, activity_date=today - timedelta(days=1), source="test")

        response = self.client.post(reverse("achievements-check-in"), {})
        self.assertEqual(response.status_code, 200)
        daily = next(item for item in response.data["overview"]["achievements"] if item["code"] == "daily_streak_3")
        self.assertEqual(daily["status"], "unlocked")
        self.assertEqual(daily["progress_current"], 3)

    def test_first_win_claim_awards_xp_and_wallet_once(self):
        organizer = self.User.objects.create_user(
            email="org@example.com",
            username="organizer",
            password="pass-12345",
            role=self.User.Role.ORGANIZER,
        )
        tenant = Tenant.objects.create(owner=organizer, name="Org", slug="org")
        tournament = Tournament.objects.create(
            tenant=tenant,
            organizer=organizer,
            title="Finals",
            game=Tournament.GameType.BGMI,
            status=Tournament.Status.COMPLETED,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
        )
        team = Team.objects.create(captain=self.user, tournament=tournament, name="Winners")
        match = Match.objects.create(tournament=tournament, match_number=1, status=Match.Status.COMPLETED)
        MatchResult.objects.create(match=match, team=team, placement=1, kills=8, total_points=20)

        overview = build_achievement_overview(self.user)
        first_win = next(item for item in overview["achievements"] if item["code"] == "first_win")
        self.assertEqual(first_win["status"], "unlocked")

        response = self.client.post(reverse("achievements-claim"), {"code": "first_win"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.wallet_balance, 5000)
        self.assertEqual(XPEvent.objects.filter(user=self.user, reason="achievement:first_win").count(), 1)

        second = self.client.post(reverse("achievements-claim"), {"code": "first_win"}, format="json")
        self.assertEqual(second.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.wallet_balance, 5000)
        self.assertEqual(XPEvent.objects.filter(user=self.user, reason="achievement:first_win").count(), 1)
