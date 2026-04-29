from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import WalletLedger
from accounts.services.wallet_service import credit_wallet, debit_wallet

User = get_user_model()


@override_settings(GOOGLE_OAUTH_CLIENT_IDS=["test-client-id.apps.googleusercontent.com"])
class GoogleAuthTests(APITestCase):
    @patch("accounts.serializers.send_welcome_email")
    @patch("accounts.serializers._verify_google_token")
    def test_google_auth_creates_new_player(self, verify_mock, welcome_mock):
        verify_mock.return_value = {
            "email": "new.player@example.com",
            "email_verified": True,
            "iss": "accounts.google.com",
            "aud": "test-client-id.apps.googleusercontent.com",
            "name": "New Player",
        }

        response = self.client.post(
            "/api/auth/google/",
            {
                "credential": "fake-token",
                "role": "player",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        self.assertEqual(response.data["profile"]["role"], "player")
        self.assertTrue(User.objects.filter(email="new.player@example.com").exists())
        welcome_mock.assert_called_once()

    @patch("accounts.serializers._verify_google_token")
    def test_google_auth_rejects_role_mismatch_for_existing_user(self, verify_mock):
        verify_mock.return_value = {
            "email": "org@example.com",
            "email_verified": True,
            "iss": "accounts.google.com",
            "aud": "test-client-id.apps.googleusercontent.com",
            "name": "Org User",
        }
        User.objects.create_user(
            email="org@example.com",
            username="orguser",
            password="StrongPass123!",
            role="organizer",
            is_email_verified=True,
        )

        response = self.client.post(
            "/api/auth/google/",
            {
                "credential": "fake-token",
                "role": "player",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("detail", response.data)


class WalletLedgerServiceTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="wallet.user@example.com",
            username="wallet-user",
            password="StrongPass123!",
            role="player",
            is_email_verified=True,
        )

    def test_credit_wallet_creates_ledger_entry(self):
        delta = credit_wallet(user_id=self.user.id, amount=1500, bucket="deposit")
        self.user.refresh_from_db()

        self.assertEqual(delta.bucket, "deposit")
        self.assertEqual(self.user.deposit_balance, 1500)
        self.assertEqual(self.user.wallet_balance, 1500)
        self.assertEqual(WalletLedger.objects.count(), 1)

    def test_credit_wallet_idempotency(self):
        first = credit_wallet(
            user_id=self.user.id,
            amount=900,
            bucket="deposit",
            idempotency_key="wallet-credit-1",
        )
        second = credit_wallet(
            user_id=self.user.id,
            amount=900,
            bucket="deposit",
            idempotency_key="wallet-credit-1",
        )
        self.user.refresh_from_db()

        self.assertEqual(first.total_after, second.total_after)
        self.assertEqual(self.user.wallet_balance, 900)
        self.assertEqual(WalletLedger.objects.filter(idempotency_key="wallet-credit-1").count(), 1)

    def test_debit_wallet_creates_debit_ledger_entry(self):
        credit_wallet(user_id=self.user.id, amount=1200, bucket="deposit")
        delta = debit_wallet(user_id=self.user.id, amount=500, bucket="deposit")
        self.user.refresh_from_db()

        self.assertEqual(delta.bucket, "deposit")
        self.assertEqual(self.user.deposit_balance, 700)
        self.assertEqual(self.user.wallet_balance, 700)
        self.assertEqual(
            WalletLedger.objects.filter(direction=WalletLedger.Direction.DEBIT).count(),
            1,
        )
