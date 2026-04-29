from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from accounts.models import User
from tournaments.models import Transaction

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
