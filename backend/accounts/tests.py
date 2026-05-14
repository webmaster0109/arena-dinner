from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ImproperlyConfigured
from django.test import RequestFactory
from django.test import SimpleTestCase
from django.test import TestCase
from django.test import override_settings
from rest_framework import status
from rest_framework.response import Response
from rest_framework.test import APITestCase

from accounts.auth_cookies import clear_auth_cookies, set_auth_cookies
from accounts.authentication import CookieJWTAuthentication
from accounts.models import WalletLedger
from accounts.security import get_client_ip
from accounts.services.wallet_service import credit_wallet, debit_wallet
from config.rate_limits import hit_rate_limit, reject_response_for_rule
from config.settings import (
    DJANGO_JWT_SIGNING_KEY_PLACEHOLDERS,
    DJANGO_SECRET_KEY_PLACEHOLDERS,
    require_configured_secret,
    require_distinct_secret,
)

User = get_user_model()


class ProductionSafetyTests(SimpleTestCase):
    def setUp(self):
        self.factory = RequestFactory()

    def test_required_secret_rejects_missing_value(self):
        with self.assertRaisesMessage(
            ImproperlyConfigured,
            "DJANGO_SECRET_KEY must be set.",
        ):
            require_configured_secret(
                "DJANGO_SECRET_KEY",
                "",
                placeholders=DJANGO_SECRET_KEY_PLACEHOLDERS,
            )

    def test_required_secret_rejects_placeholder_value(self):
        with self.assertRaisesMessage(
            ImproperlyConfigured,
            "DJANGO_SECRET_KEY must not use a placeholder value.",
        ):
            require_configured_secret(
                "DJANGO_SECRET_KEY",
                "replace-with-long-secure-secret-at-least-32-bytes",
                placeholders=DJANGO_SECRET_KEY_PLACEHOLDERS,
            )

    def test_required_secret_rejects_short_value(self):
        with self.assertRaisesMessage(
            ImproperlyConfigured,
            "DJANGO_JWT_SIGNING_KEY must be at least 32 bytes.",
        ):
            require_configured_secret(
                "DJANGO_JWT_SIGNING_KEY",
                "too-short",
                placeholders=DJANGO_JWT_SIGNING_KEY_PLACEHOLDERS,
            )

    def test_jwt_signing_key_must_not_reuse_django_secret_key(self):
        shared_secret = "x" * 40
        with self.assertRaisesMessage(
            ImproperlyConfigured,
            "DJANGO_JWT_SIGNING_KEY must be different from DJANGO_SECRET_KEY.",
        ):
            require_distinct_secret(
                "DJANGO_JWT_SIGNING_KEY",
                shared_secret,
                "DJANGO_SECRET_KEY",
                shared_secret,
            )

    @override_settings(TRUSTED_PROXY_IPS=[])
    def test_client_ip_ignores_forwarded_headers_without_trusted_proxy(self):
        request = self.factory.get(
            "/",
            HTTP_X_FORWARDED_FOR="198.51.100.10, 10.0.0.1",
            HTTP_X_REAL_IP="198.51.100.11",
            REMOTE_ADDR="203.0.113.20",
        )

        self.assertEqual(get_client_ip(request), "203.0.113.20")

    @override_settings(TRUSTED_PROXY_IPS=["10.0.0.1"])
    def test_client_ip_accepts_forwarded_headers_from_trusted_proxy(self):
        request = self.factory.get(
            "/",
            HTTP_X_FORWARDED_FOR="198.51.100.10, 10.0.0.1",
            REMOTE_ADDR="10.0.0.1",
        )

        self.assertEqual(get_client_ip(request), "198.51.100.10")

    @override_settings(RATE_LIMIT_FAIL_CLOSED=True, RATE_LIMIT_BACKEND_FAILURE_RETRY_AFTER_SECONDS=30)
    @patch("config.rate_limits._redis", side_effect=RuntimeError("redis down"))
    def test_rate_limit_backend_failure_fails_closed(self, _redis_mock):
        allowed, retry_after = hit_rate_limit("login", "blocked@example.com")

        self.assertFalse(allowed)
        self.assertEqual(retry_after, -30)

        response = reject_response_for_rule("login", retry_after)

        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(response.data["code"], "rate_limit_backend_unavailable")
        self.assertEqual(response["Retry-After"], "30")

    @override_settings(
        JWT_ACCESS_COOKIE_NAME="test_access",
        JWT_REFRESH_COOKIE_NAME="test_refresh",
        JWT_COOKIE_SECURE=True,
        JWT_COOKIE_SAMESITE="Lax",
        JWT_COOKIE_DOMAIN="",
        JWT_ACCESS_COOKIE_PATH="/",
        JWT_REFRESH_COOKIE_PATH="/api/auth/",
    )
    def test_auth_cookies_are_http_only_and_path_scoped(self):
        response = set_auth_cookies(Response(), access="access-token", refresh="refresh-token")

        access_cookie = response.cookies[settings.JWT_ACCESS_COOKIE_NAME]
        refresh_cookie = response.cookies[settings.JWT_REFRESH_COOKIE_NAME]

        self.assertTrue(access_cookie["httponly"])
        self.assertTrue(refresh_cookie["httponly"])
        self.assertEqual(access_cookie["secure"], True)
        self.assertEqual(access_cookie["samesite"], "Lax")
        self.assertEqual(access_cookie["path"], "/")
        self.assertEqual(refresh_cookie["path"], "/api/auth/")

        clear_auth_cookies(response)
        self.assertEqual(response.cookies[settings.JWT_ACCESS_COOKIE_NAME]["max-age"], 0)
        self.assertEqual(response.cookies[settings.JWT_REFRESH_COOKIE_NAME]["max-age"], 0)

    @override_settings(JWT_ACCESS_COOKIE_NAME="test_access")
    def test_cookie_jwt_authentication_reads_access_cookie(self):
        request = self.factory.get("/")
        request.COOKIES[settings.JWT_ACCESS_COOKIE_NAME] = "cookie-access-token"
        user = object()
        auth = CookieJWTAuthentication()

        with patch.object(auth, "get_validated_token", return_value="validated") as validate_mock:
            with patch.object(auth, "get_user", return_value=user) as user_mock:
                result = auth.authenticate(request)

        self.assertEqual(result, (user, "validated"))
        validate_mock.assert_called_once_with("cookie-access-token")
        user_mock.assert_called_once_with("validated")


class RegisterEndpointTests(APITestCase):
    @patch("accounts.serializers.send_welcome_email")
    def test_register_allows_public_organizer_registration(self, welcome_mock):
        response = self.client.post(
            "/api/auth/register/",
            {
                "email": "new.organizer@example.com",
                "username": "new-organizer",
                "password": "StrongPass123!",
                "role": User.Role.ORGANIZER,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        self.assertEqual(response.data["profile"]["role"], User.Role.ORGANIZER)
        self.assertTrue(
            User.objects.filter(
                email="new.organizer@example.com",
                role=User.Role.ORGANIZER,
                is_email_verified=True,
            ).exists()
        )
        welcome_mock.assert_called_once()

    def test_register_rejects_public_admin_registration(self):
        response = self.client.post(
            "/api/auth/register/",
            {
                "email": "bad.admin@example.com",
                "username": "bad-admin",
                "password": "StrongPass123!",
                "role": User.Role.ADMIN,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("role", response.data)
        self.assertFalse(User.objects.filter(email="bad.admin@example.com").exists())

    def test_register_keeps_players_on_otp_registration(self):
        response = self.client.post(
            "/api/auth/register/",
            {
                "email": "new.player@example.com",
                "username": "new-player",
                "password": "StrongPass123!",
                "role": User.Role.PLAYER,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("OTP verification", response.data["detail"])
        self.assertFalse(User.objects.filter(email="new.player@example.com").exists())


@override_settings(GOOGLE_OAUTH_CLIENT_IDS=["test-client-id.apps.googleusercontent.com"])
class GoogleAuthTests(APITestCase):
    @patch("accounts.serializers.send_welcome_email")
    @patch("accounts.serializers._verify_google_token")
    def test_google_auth_creates_new_player(self, verify_mock, welcome_mock):
        verify_mock.return_value = {
            "sub": "google-sub-new-player",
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
        self.assertNotIn("access", response.data)
        self.assertNotIn("refresh", response.data)
        self.assertIn(settings.JWT_ACCESS_COOKIE_NAME, response.cookies)
        self.assertIn(settings.JWT_REFRESH_COOKIE_NAME, response.cookies)
        self.assertEqual(response.data["profile"]["role"], "player")
        self.assertTrue(User.objects.filter(email="new.player@example.com").exists())
        welcome_mock.assert_called_once()

    @patch("accounts.serializers._verify_google_token")
    def test_google_auth_rejects_role_mismatch_for_existing_user(self, verify_mock):
        verify_mock.return_value = {
            "sub": "google-sub-org-user",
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

    @patch("accounts.serializers._verify_google_token")
    def test_google_auth_uses_linked_google_sub(self, verify_mock):
        verify_mock.return_value = {
            "sub": "google-sub-123",
            "email": "different.email@example.com",
            "email_verified": True,
            "iss": "accounts.google.com",
            "aud": "test-client-id.apps.googleusercontent.com",
            "name": "Linked User",
        }
        user = User.objects.create_user(
            email="local.account@example.com",
            username="linked-local",
            password="StrongPass123!",
            role="player",
            is_email_verified=True,
            google_sub="google-sub-123",
            google_email="old.google@example.com",
        )

        response = self.client.post(
            "/api/auth/google/",
            {
                "credential": "fake-token",
                "role": "player",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["user"]["id"], str(user.id))
        user.refresh_from_db()
        self.assertEqual(user.google_email, "different.email@example.com")

    @patch("accounts.serializers._verify_google_token")
    def test_google_connect_links_current_user(self, verify_mock):
        verify_mock.return_value = {
            "sub": "google-connect-sub",
            "email": "connect.me@gmail.com",
            "email_verified": True,
            "iss": "accounts.google.com",
            "aud": "test-client-id.apps.googleusercontent.com",
            "name": "Connect Me",
        }
        user = User.objects.create_user(
            email="player@example.com",
            username="player1",
            password="StrongPass123!",
            role="player",
            is_email_verified=True,
        )
        self.client.force_authenticate(user=user)

        response = self.client.post(
            "/api/auth/google/connect/",
            {"credential": "fake-token"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["profile"]["google_connected"], True)
        self.assertEqual(response.data["profile"]["google_email"], "connect.me@gmail.com")

    @patch("accounts.serializers._verify_google_token")
    def test_google_connect_rejects_sub_already_linked_elsewhere(self, verify_mock):
        verify_mock.return_value = {
            "sub": "shared-google-sub",
            "email": "shared@gmail.com",
            "email_verified": True,
            "iss": "accounts.google.com",
            "aud": "test-client-id.apps.googleusercontent.com",
            "name": "Shared",
        }
        owner = User.objects.create_user(
            email="owner@example.com",
            username="owner-user",
            password="StrongPass123!",
            role="player",
            is_email_verified=True,
            google_sub="shared-google-sub",
            google_email="shared@gmail.com",
        )
        target = User.objects.create_user(
            email="target@example.com",
            username="target-user",
            password="StrongPass123!",
            role="player",
            is_email_verified=True,
        )
        self.client.force_authenticate(user=target)

        response = self.client.post(
            "/api/auth/google/connect/",
            {"credential": "fake-token"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("detail", response.data)
        self.assertTrue(User.objects.filter(id=owner.id, google_sub="shared-google-sub").exists())

    def test_google_disconnect_clears_linked_fields(self):
        user = User.objects.create_user(
            email="disconnect@example.com",
            username="disconnect-user",
            password="StrongPass123!",
            role="player",
            is_email_verified=True,
            google_sub="google-sub-disconnect",
            google_email="disconnect@gmail.com",
        )
        self.client.force_authenticate(user=user)

        response = self.client.delete("/api/auth/google/connect/", format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        user.refresh_from_db()
        self.assertIsNone(user.google_sub)
        self.assertIsNone(user.google_email)
        self.assertIsNone(user.google_linked_at)
        self.assertEqual(response.data["profile"]["google_connected"], False)

    def test_google_disconnect_requires_usable_password(self):
        user = User.objects.create_user(
            email="google-only@example.com",
            username="google-only",
            password="StrongPass123!",
            role="player",
            is_email_verified=True,
            google_sub="google-only-sub",
            google_email="google-only@gmail.com",
        )
        user.set_unusable_password()
        user.save(update_fields=["password", "updated_at"])
        self.client.force_authenticate(user=user)

        response = self.client.delete("/api/auth/google/connect/", format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("detail", response.data)


class DiscordAuthTests(APITestCase):
    @patch("accounts.serializers._is_discord_auth_enabled", return_value=False)
    def test_discord_auth_rejects_when_disabled(self, _enabled_mock):
        response = self.client.post(
            "/api/auth/discord/",
            {"code": "fake-code", "role": "player"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("detail", response.data)

    @patch("accounts.serializers.send_welcome_email")
    @patch("accounts.serializers._fetch_discord_profile")
    @patch("accounts.serializers._exchange_discord_code")
    @patch("accounts.serializers._is_discord_auth_enabled", return_value=True)
    def test_discord_auth_creates_new_player(
        self,
        _enabled_mock,
        exchange_mock,
        profile_mock,
        welcome_mock,
    ):
        exchange_mock.return_value = "discord-access-token"
        profile_mock.return_value = {
            "id": "discord-user-1",
            "email": "discord.new@example.com",
            "verified": True,
            "username": "discord_new",
        }

        response = self.client.post(
            "/api/auth/discord/",
            {"code": "discord-code", "role": "player"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("access", response.data)
        self.assertNotIn("refresh", response.data)
        self.assertIn(settings.JWT_ACCESS_COOKIE_NAME, response.cookies)
        self.assertIn(settings.JWT_REFRESH_COOKIE_NAME, response.cookies)
        self.assertTrue(User.objects.filter(email="discord.new@example.com", discord_id="discord-user-1").exists())
        welcome_mock.assert_called_once()

    @patch("accounts.serializers._fetch_discord_profile")
    @patch("accounts.serializers._exchange_discord_code")
    @patch("accounts.serializers._is_discord_auth_enabled", return_value=True)
    def test_discord_connect_links_current_user(self, _enabled_mock, exchange_mock, profile_mock):
        exchange_mock.return_value = "discord-connect-token"
        profile_mock.return_value = {
            "id": "discord-connect-1",
            "email": "discord.connect@example.com",
            "verified": True,
            "username": "discord_connect",
        }
        user = User.objects.create_user(
            email="player.discord@example.com",
            username="player-discord",
            password="StrongPass123!",
            role="player",
            is_email_verified=True,
        )
        self.client.force_authenticate(user=user)

        response = self.client.post(
            "/api/auth/discord/connect/",
            {"code": "discord-code"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["profile"]["discord_connected"], True)
        self.assertEqual(response.data["profile"]["discord_email"], "discord.connect@example.com")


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
