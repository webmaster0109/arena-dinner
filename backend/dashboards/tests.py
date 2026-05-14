from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from kyc.models import KYCProfile, PhoneVerification
from referrals.models import Referral, ReferralCode
from tournaments.models import (
    Match,
    MatchResult,
    PrizeDistribution,
    PrizeDistributionEntry,
    Registration,
    Team,
    Tournament,
    Transaction,
    WithdrawalRequest,
)

from .models import PaymentRiskReview
from .read_models import (
    refresh_admin_finance_snapshot,
    refresh_daily_finance_summaries,
    refresh_daily_finance_summary,
)


class DailyFinanceSummaryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="player@example.com",
            username="player_one",
            password="StrongPass123!",
            role=User.Role.PLAYER,
        )

    def test_refresh_daily_finance_summary_rolls_up_amounts_and_status_counts(self):
        today = timezone.localdate()
        Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.DEPOSIT,
            status=Transaction.Status.SUCCESS,
            amount=100,
            description="deposit",
        )
        Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.ENTRY_FEE,
            status=Transaction.Status.SUCCESS,
            amount=50,
            description="entry",
        )
        Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.PRIZE_PAYOUT,
            status=Transaction.Status.SUCCESS,
            amount=20,
            description="payout",
        )
        Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.WITHDRAWAL,
            status=Transaction.Status.SUCCESS,
            amount=10,
            description="withdrawal",
        )
        Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.REFUND,
            status=Transaction.Status.SUCCESS,
            amount=5,
            description="refund",
        )
        Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.DEPOSIT,
            status=Transaction.Status.PENDING,
            amount=30,
            description="pending deposit",
        )
        Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.REFUND,
            status=Transaction.Status.FAILED,
            amount=7,
            description="failed refund",
        )

        summary = refresh_daily_finance_summary(today)
        self.assertEqual(summary.deposits, 100)
        self.assertEqual(summary.entry_fees, 50)
        self.assertEqual(summary.prize_payouts, 20)
        self.assertEqual(summary.withdrawals, 10)
        self.assertEqual(summary.refunds, 5)
        self.assertEqual(summary.platform_revenue, 150)
        self.assertEqual(summary.total_count, 7)
        self.assertEqual(summary.pending_count, 1)
        self.assertEqual(summary.failed_count, 1)
        self.assertEqual(summary.success_count, 5)

    def test_refresh_admin_finance_snapshot_uses_daily_summary_totals(self):
        now = timezone.now()
        yesterday = now - timedelta(days=1)

        tx1 = Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.DEPOSIT,
            status=Transaction.Status.SUCCESS,
            amount=100,
            description="d1 deposit",
        )
        tx2 = Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.WITHDRAWAL,
            status=Transaction.Status.SUCCESS,
            amount=40,
            description="d2 withdrawal",
        )
        tx3 = Transaction.objects.create(
            user=self.user,
            type=Transaction.Type.ENTRY_FEE,
            status=Transaction.Status.SUCCESS,
            amount=20,
            description="d1 entry",
        )

        Transaction.objects.filter(id=tx1.id).update(created_at=yesterday)
        Transaction.objects.filter(id=tx3.id).update(created_at=yesterday)
        tx1.refresh_from_db(fields=["created_at"])
        tx2.refresh_from_db(fields=["created_at"])

        refresh_daily_finance_summaries(tx1.created_at.date(), tx2.created_at.date())
        snapshot = refresh_admin_finance_snapshot()

        self.assertEqual(snapshot.deposits, 100)
        self.assertEqual(snapshot.entry_fees, 20)
        self.assertEqual(snapshot.withdrawals, 40)
        self.assertEqual(snapshot.platform_revenue, 120)


class PlayerReputationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.player = User.objects.create_user(
            email="reputation@example.com",
            username="reputation_player",
            password="StrongPass123!",
            role=User.Role.PLAYER,
            is_email_verified=True,
            phone_number="9876543210",
        )
        self.organizer = User.objects.create_user(
            email="reputation-organizer@example.com",
            username="reputation_organizer",
            password="StrongPass123!",
            role=User.Role.ORGANIZER,
        )
        self.client.force_authenticate(self.player)

    def test_player_reputation_endpoint_rolls_up_profile_stats(self):
        tournament = Tournament.objects.create(
            organizer=self.organizer,
            title="Reputation Cup",
            game=Tournament.GameType.BGMI,
            status=Tournament.Status.COMPLETED,
            team_size=Tournament.TeamSize.SQUAD,
            total_slots=16,
            prize_pool=100_000,
            start_date=timezone.now(),
        )
        team = Team.objects.create(name="Reputation Squad", captain=self.player, tournament=tournament)
        Registration.objects.create(
            tournament=tournament,
            team=team,
            payment_status=Registration.PaymentStatus.PAID,
            approval_status=Registration.ApprovalStatus.APPROVED,
        )
        match = Match.objects.create(
            tournament=tournament,
            match_number=1,
            status=Match.Status.COMPLETED,
        )
        MatchResult.objects.create(
            match=match,
            team=team,
            placement=1,
            kills=8,
            placement_points=15,
            kill_points=8,
            total_points=23,
        )
        distribution = PrizeDistribution.objects.create(
            tournament=tournament,
            match=match,
            triggered_by=self.organizer,
            total_distributed=50_000,
        )
        prize_tx = Transaction.objects.create(
            user=self.player,
            tournament=tournament,
            type=Transaction.Type.PRIZE_PAYOUT,
            status=Transaction.Status.SUCCESS,
            amount=50_000,
            description="Winner payout",
        )
        PrizeDistributionEntry.objects.create(
            distribution=distribution,
            user=self.player,
            team=team,
            position=1,
            amount=50_000,
            transaction=prize_tx,
        )
        KYCProfile.objects.create(user=self.player, status=KYCProfile.Status.VERIFIED)
        PhoneVerification.objects.create(
            user=self.player,
            phone_number="9876543210",
            status=PhoneVerification.Status.VERIFIED,
            verified_at=timezone.now(),
            expires_at=timezone.now() + timedelta(minutes=10),
        )
        referee = User.objects.create_user(
            email="reputation-referee@example.com",
            username="reputation_referee",
            password="StrongPass123!",
            role=User.Role.PLAYER,
        )
        code = ReferralCode.get_or_create_for_user(self.player)
        Referral.objects.create(
            referrer=self.player,
            referee=referee,
            referral_code=code,
            status=Referral.Status.CONFIRMED,
        )

        response = self.client.get("/api/dashboards/player/reputation/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.data["stats"]["completed_tournaments"], 1)
        self.assertEqual(response.data["stats"]["wins"], 1)
        self.assertEqual(response.data["stats"]["win_rate"], 100.0)
        self.assertEqual(response.data["stats"]["total_kills"], 8)
        self.assertEqual(response.data["stats"]["prize_total"], 50_000)
        self.assertTrue(response.data["verification"]["kyc_verified"])
        self.assertTrue(response.data["verification"]["phone_verified"])
        self.assertEqual(response.data["referrals"]["successful_invites"], 1)
        self.assertEqual(response.data["past_tournaments"][0]["performance"]["prize_amount"], 50_000)
        badge_codes = {badge["code"] for badge in response.data["badges"]}
        self.assertIn("verified_kyc", badge_codes)
        self.assertIn("winner", badge_codes)


class PaymentRiskReviewApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            email="risk-admin@example.com",
            username="risk_admin",
            password="StrongPass123!",
            role=User.Role.ADMIN,
        )
        self.player = User.objects.create_user(
            email="risk-player@example.com",
            username="risk_player",
            password="StrongPass123!",
            role=User.Role.PLAYER,
            winning_balance=50_000,
            wallet_balance=50_000,
        )
        self.withdrawal = WithdrawalRequest.objects.create(
            user=self.player,
            amount=20_000,
            status=WithdrawalRequest.Status.PENDING,
            metadata={"payout_details": {"method": "upi", "upi_id": "risk@upi"}},
        )
        self.transaction = Transaction.objects.create(
            user=self.player,
            type=Transaction.Type.WITHDRAWAL,
            status=Transaction.Status.PENDING,
            amount=20_000,
            description="Risk test withdrawal",
            metadata={"withdrawal_request_id": str(self.withdrawal.id)},
        )
        self.risk = PaymentRiskReview.objects.create(
            risk_type=PaymentRiskReview.RiskType.WITHDRAWAL,
            user=self.player,
            transaction=self.transaction,
            withdrawal=self.withdrawal,
            score=55,
            risk_level=PaymentRiskReview.RiskLevel.HIGH,
            status=PaymentRiskReview.Status.PENDING_REVIEW,
            signals={"withdraw_attempts_24h": 3},
        )
        self.client.force_authenticate(self.admin)

    def test_admin_can_fetch_pending_risk_queue(self):
        response = self.client.get("/api/dashboards/admin/risk-reviews/?status=pending_review")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertGreaterEqual(response.data["summary"]["pending_review"], 1)
        self.assertTrue(any(item["id"] == str(self.risk.id) for item in response.data["results"]))

    def test_admin_can_approve_risk_review(self):
        response = self.client.post(
            f"/api/dashboards/admin/risk-reviews/{self.risk.id}/decision/",
            {"decision": "approved", "note": "Manual verification complete."},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.risk.refresh_from_db()
        self.assertEqual(self.risk.status, PaymentRiskReview.Status.APPROVED)
        self.assertEqual(self.risk.reviewed_by_id, self.admin.id)
