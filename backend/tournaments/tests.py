from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from tournaments.match_plan import sync_tournament_match_plan
from tournaments.models import Match, MatchSchedule, Notification, Registration, Team, Tenant, Tournament, TournamentTemplate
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


class PublicTournamentCalendarApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.organizer = User.objects.create_user(
            email="calendar.organizer@example.com",
            username="calendar-org",
            password="StrongPass123!",
            role=User.Role.ORGANIZER,
            display_name="Calendar Organizer",
        )
        self.tenant = Tenant.objects.create(
            owner=self.organizer,
            name="Verified Calendar Org",
            slug="verified-calendar-org",
            is_verified=True,
        )

    def _create_tournament(self, **overrides) -> Tournament:
        defaults = {
            "tenant": self.tenant,
            "organizer": self.organizer,
            "title": "Public Calendar Cup",
            "game": Tournament.GameType.BGMI,
            "status": Tournament.Status.OPEN,
            "team_size": Tournament.TeamSize.SQUAD,
            "total_slots": 16,
            "entry_fee": 0,
            "prize_pool": 250000,
            "registration_deadline": timezone.now() + timedelta(days=2),
            "start_date": timezone.now() + timedelta(days=3),
            "is_private": False,
        }
        defaults.update(overrides)
        return Tournament.objects.create(**defaults)

    def test_public_calendar_exposes_only_public_upcoming_tournaments(self):
        public_tournament = self._create_tournament(title="Visible Public Cup")
        self._create_tournament(title="Hidden Private Cup", is_private=True)
        self._create_tournament(title="Hidden Draft Cup", status=Tournament.Status.DRAFT)
        self._create_tournament(
            title="Hidden Past Cup",
            start_date=timezone.now() - timedelta(days=2),
            registration_deadline=timezone.now() - timedelta(days=3),
        )

        response = self.client.get("/api/tournaments/calendar/", format="json")

        self.assertEqual(response.status_code, 200, response.content)
        titles = {item["title"] for item in response.data["results"]}
        self.assertEqual(titles, {public_tournament.title})
        item = response.data["results"][0]
        self.assertNotIn("private_code", item)
        self.assertEqual(item["organizer"]["name"], "Verified Calendar Org")
        self.assertTrue(item["organizer"]["is_verified"])

    def test_public_calendar_filters_game_mode_entry_and_date_range(self):
        matching = self._create_tournament(
            title="Paid Duo Free Fire",
            game=Tournament.GameType.FREEFIRE,
            team_size=Tournament.TeamSize.DUO,
            entry_fee=15000,
            start_date=timezone.now() + timedelta(days=5),
        )
        self._create_tournament(
            title="Free Squad BGMI",
            game=Tournament.GameType.BGMI,
            team_size=Tournament.TeamSize.SQUAD,
            entry_fee=0,
            start_date=timezone.now() + timedelta(days=5),
        )

        target_day = timezone.localdate(matching.start_date)
        response = self.client.get(
            "/api/tournaments/calendar/",
            {
                "game": Tournament.GameType.FREEFIRE,
                "mode": Tournament.TeamSize.DUO,
                "entry_type": "paid",
                "date_from": target_day.isoformat(),
                "date_to": target_day.isoformat(),
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual([item["title"] for item in response.data["results"]], [matching.title])


class TournamentMatchPlanArchitectureTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.organizer = User.objects.create_user(
            email="organizer2@example.com",
            username="org2",
            password="StrongPass123!",
            role=User.Role.ORGANIZER,
        )
        self.tenant = Tenant.objects.create(
            owner=self.organizer,
            name="Arena Tenant",
            slug="arena-tenant",
        )
        self.client.force_authenticate(self.organizer)

    def _create_tournament(self, *, game: str, title: str) -> Tournament:
        response = self.client.post(
            "/api/tournaments/",
            {
                "tenant_id": str(self.tenant.id),
                "title": title,
                "game": game,
                "status": Tournament.Status.OPEN,
                "team_size": Tournament.TeamSize.SQUAD,
                "total_slots": 16,
                "entry_fee": 0,
                "prize_pool": 0,
                "mvp_prize": 0,
                "approval_mode": Tournament.ApprovalMode.AUTO,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        return Tournament.objects.get(id=response.data["id"])

    def test_tournament_create_auto_generates_bgmi_match_plan(self):
        tournament = self._create_tournament(game=Tournament.GameType.BGMI, title="BGMI Plan")

        matches = list(Match.objects.filter(tournament=tournament).order_by("match_number"))
        self.assertEqual(len(matches), 3)
        self.assertEqual([m.match_number for m in matches], [1, 2, 3])
        self.assertEqual([m.map for m in matches], ["Erangel", "Miramar", "Rondo"])

    def test_tournament_create_auto_generates_freefire_match_plan(self):
        tournament = self._create_tournament(game=Tournament.GameType.FREEFIRE, title="FF Plan")

        matches = list(Match.objects.filter(tournament=tournament).order_by("match_number"))
        self.assertEqual(len(matches), 6)
        self.assertEqual([m.match_number for m in matches], [1, 2, 3, 4, 5, 6])
        self.assertEqual(
            [m.map for m in matches],
            ["Bermuda", "Purgatory", "Kalahari", "Alpine", "Nexterra", "Solara"],
        )

    def test_live_control_rejects_invalid_match_number_for_game(self):
        tournament = Tournament.objects.create(
            tenant=self.tenant,
            organizer=self.organizer,
            title="BGMI Live",
            game=Tournament.GameType.BGMI,
            status=Tournament.Status.OPEN,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
        )
        sync_tournament_match_plan(tournament)

        player = User.objects.create_user(
            email="player1@example.com",
            username="player1",
            password="StrongPass123!",
            role=User.Role.PLAYER,
        )
        team = Team.objects.create(name="Alpha", captain=player, tournament=tournament)
        Registration.objects.create(tournament=tournament, team=team)

        response = self.client.post(
            f"/api/tournaments/{tournament.id}/live-control/",
            {
                "match_number": 4,
                "entries": [
                    {
                        "team_id": str(team.id),
                        "placement": 1,
                        "kills": 5,
                    }
                ],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("between 1 and 3", str(response.data))

    def test_live_control_response_contains_match_plan_metadata(self):
        tournament = Tournament.objects.create(
            tenant=self.tenant,
            organizer=self.organizer,
            title="FF Live",
            game=Tournament.GameType.FREEFIRE,
            status=Tournament.Status.OPEN,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
        )
        sync_tournament_match_plan(tournament)

        player = User.objects.create_user(
            email="player2@example.com",
            username="player2",
            password="StrongPass123!",
            role=User.Role.PLAYER,
        )
        team = Team.objects.create(name="Beta", captain=player, tournament=tournament)
        Registration.objects.create(tournament=tournament, team=team)

        response = self.client.get(
            f"/api/tournaments/{tournament.id}/live-control/?match_number=2",
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["required_match_count"], 6)
        self.assertEqual(response.data["current_match_map"], "Purgatory")
        self.assertEqual(len(response.data["match_plan"]), 6)

    def test_match_flow_pause_resume_start_next_sequence(self):
        tournament = Tournament.objects.create(
            tenant=self.tenant,
            organizer=self.organizer,
            title="BGMI Flow",
            game=Tournament.GameType.BGMI,
            status=Tournament.Status.OPEN,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
        )
        sync_tournament_match_plan(tournament)

        # Cannot pause before any match is completed.
        pause_before = self.client.post(
            f"/api/tournaments/{tournament.id}/matches/flow/",
            {"action": "pause"},
            format="json",
        )
        self.assertEqual(pause_before.status_code, 400, pause_before.content)

        # Start first match.
        start_first = self.client.post(
            f"/api/tournaments/{tournament.id}/matches/flow/",
            {"action": "start_next_match"},
            format="json",
        )
        self.assertEqual(start_first.status_code, 200, start_first.content)
        self.assertEqual(start_first.data["active_match_number"], 1)
        self.assertEqual(start_first.data["flow_state"], Tournament.FlowState.MATCH_LIVE)

        # Complete first match using live-control.
        player = User.objects.create_user(
            email="player3@example.com",
            username="player3",
            password="StrongPass123!",
            role=User.Role.PLAYER,
        )
        team = Team.objects.create(name="Gamma", captain=player, tournament=tournament)
        Registration.objects.create(tournament=tournament, team=team)

        complete_first = self.client.post(
            f"/api/tournaments/{tournament.id}/live-control/",
            {
                "match_number": 1,
                "entries": [
                    {
                        "team_id": str(team.id),
                        "placement": 1,
                        "kills": 8,
                    }
                ],
                "mark_completed": True,
            },
            format="json",
        )
        self.assertEqual(complete_first.status_code, 200, complete_first.content)
        self.assertEqual(complete_first.data["flow_state"], Tournament.FlowState.NEXT_MATCH_PENDING)

        pause_after = self.client.post(
            f"/api/tournaments/{tournament.id}/matches/flow/",
            {"action": "pause"},
            format="json",
        )
        self.assertEqual(pause_after.status_code, 200, pause_after.content)
        self.assertEqual(pause_after.data["flow_state"], Tournament.FlowState.PAUSED)

        resume_after = self.client.post(
            f"/api/tournaments/{tournament.id}/matches/flow/",
            {"action": "resume"},
            format="json",
        )
        self.assertEqual(resume_after.status_code, 200, resume_after.content)
        self.assertEqual(resume_after.data["flow_state"], Tournament.FlowState.NEXT_MATCH_PENDING)

        start_second = self.client.post(
            f"/api/tournaments/{tournament.id}/matches/flow/",
            {"action": "start_next_match"},
            format="json",
        )
        self.assertEqual(start_second.status_code, 200, start_second.content)
        self.assertEqual(start_second.data["active_match_number"], 2)


class TournamentTemplateApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.organizer = User.objects.create_user(
            email="tmpl.organizer@example.com",
            username="tmpl-organizer",
            password="StrongPass123!",
            role=User.Role.ORGANIZER,
        )
        self.tenant = Tenant.objects.create(
            owner=self.organizer,
            name="Template Tenant",
            slug="template-tenant",
        )
        self.client.force_authenticate(self.organizer)

    def test_create_template_from_preset(self):
        response = self.client.post(
            "/api/tournament-templates/from-preset/",
            {
                "preset_key": TournamentTemplate.PresetKey.BGMI,
                "tenant_id": str(self.tenant.id),
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.data["preset_key"], TournamentTemplate.PresetKey.BGMI)
        self.assertEqual(response.data["game"], Tournament.GameType.BGMI)
        self.assertEqual(response.data["tenant_id"], str(self.tenant.id))

    def test_tournament_create_can_apply_template_defaults(self):
        template = TournamentTemplate.objects.create(
            organizer=self.organizer,
            tenant=self.tenant,
            name="BGMI Pro Template",
            preset_key=TournamentTemplate.PresetKey.BGMI,
            game=Tournament.GameType.BGMI,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=32,
            entry_fee=1000,
            prize_pool=5000,
            prize_distribution={"1": 3000, "2": 1500, "3": 500},
            mvp_prize=200,
            rules="Preset rules",
            payout_split_rules={"1": 3000, "2": 1500, "3": 500},
            approval_mode=Tournament.ApprovalMode.AUTO,
        )
        response = self.client.post(
            "/api/tournaments/",
            {
                "tenant_id": str(self.tenant.id),
                "template_id": str(template.id),
                "title": "Template Applied Cup",
                "status": Tournament.Status.OPEN,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        tournament = Tournament.objects.get(id=response.data["id"])
        self.assertEqual(tournament.template_id, template.id)
        self.assertEqual(tournament.game, Tournament.GameType.BGMI)
        self.assertEqual(tournament.team_size, Tournament.TeamSize.SQUAD)
        self.assertEqual(tournament.total_slots, 32)
        self.assertEqual(tournament.prize_distribution, {"1": 3000, "2": 1500, "3": 500})
        matches = list(Match.objects.filter(tournament=tournament).order_by("match_number"))
        self.assertEqual([match.map for match in matches], ["Erangel", "Miramar", "Rondo"])


class TournamentSponsorshipApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.organizer = User.objects.create_user(
            email="sponsor-org@example.com",
            username="sponsor_org",
            password="StrongPass123!",
            role=User.Role.ORGANIZER,
        )
        self.tenant = Tenant.objects.create(
            owner=self.organizer,
            name="Sponsor Tenant",
            slug="sponsor-tenant",
        )
        self.tournament = Tournament.objects.create(
            tenant=self.tenant,
            organizer=self.organizer,
            title="Sponsor Cup",
            game=Tournament.GameType.BGMI,
            status=Tournament.Status.OPEN,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
            start_date=timezone.now() + timedelta(days=2),
        )
        self.client.force_authenticate(self.organizer)

    def test_organizer_can_create_sponsor_slot(self):
        response = self.client.post(
            f"/api/tournaments/{self.tournament.id}/sponsors/",
            {
                "sponsor_name": "Acme",
                "slot_name": "Main Hero",
                "placement": "hero",
                "image_url": "https://example.com/acme.png",
                "click_url": "https://acme.example.com",
                "priority": 5,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.data["sponsor_name"], "Acme")
        self.assertEqual(response.data["placement"], "hero")

    def test_sponsor_impression_is_deduplicated_per_hour_fingerprint(self):
        create = self.client.post(
            f"/api/tournaments/{self.tournament.id}/sponsors/",
            {
                "sponsor_name": "Beta Corp",
                "slot_name": "Sidebar 1",
                "placement": "sidebar",
                "image_url": "https://example.com/beta.png",
                "priority": 10,
            },
            format="json",
        )
        self.assertEqual(create.status_code, 201, create.content)
        slot_id = create.data["id"]
        self.client.force_authenticate(user=None)

        first = self.client.post(
            f"/api/tournaments/{self.tournament.id}/sponsors/{slot_id}/impressions/",
            {"referrer": "/tournaments"},
            format="json",
            HTTP_USER_AGENT="pytest-browser",
            HTTP_X_DEVICE_ID="device-1",
            REMOTE_ADDR="203.0.113.11",
        )
        second = self.client.post(
            f"/api/tournaments/{self.tournament.id}/sponsors/{slot_id}/impressions/",
            {"referrer": "/tournaments"},
            format="json",
            HTTP_USER_AGENT="pytest-browser",
            HTTP_X_DEVICE_ID="device-1",
            REMOTE_ADDR="203.0.113.11",
        )

        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(first.data["tracked"], True)
        self.assertEqual(second.status_code, 200, second.content)
        self.assertEqual(second.data["tracked"], False)
