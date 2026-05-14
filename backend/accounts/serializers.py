from __future__ import annotations

import re
import secrets
from urllib.parse import urlparse
import logging

import requests as http_requests

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.db import transaction
from django.utils import timezone
from google.auth import exceptions as google_auth_exceptions
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from config.email_events import (
    send_new_device_alert_email,
    send_password_reset_email,
    send_registration_otp_email,
    send_welcome_email,
)
from referrals.models import apply_referral_code, finalize_referral_for_user_signup
from referrals.services import ReferralValidationError

from .models import EmailOTP, LoginDevice, PasswordResetToken, User
from .security import (
    generate_numeric_otp,
    generate_secure_token,
    get_client_ip,
    hash_secret,
    otp_expiry_time,
    password_reset_expiry_time,
    resolve_ip_location,
)

GOOGLE_ALLOWED_ROLES = {User.Role.PLAYER, User.Role.ORGANIZER}
DISCORD_ALLOWED_ROLES = {User.Role.PLAYER, User.Role.ORGANIZER}
PUBLIC_REGISTER_ALLOWED_ROLES = {User.Role.ORGANIZER}
USERNAME_SANITIZER = re.compile(r"[^a-zA-Z0-9_.+-]+")
logger = logging.getLogger(__name__)


def _coerce_bool(value) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes"}
    return False


def _sanitize_username(seed: str) -> str:
    normalized = USERNAME_SANITIZER.sub("_", seed).strip("._-").lower()
    if not normalized:
        return "player"
    return normalized[:150]


def _unique_username(preferred: str) -> str:
    base = _sanitize_username(preferred)
    if not User.objects.filter(username__iexact=base).exists():
        return base

    for _ in range(20):
        suffix = f"_{secrets.token_hex(3)}"
        candidate = f"{base[:150 - len(suffix)]}{suffix}"
        if not User.objects.filter(username__iexact=candidate).exists():
            return candidate
    raise serializers.ValidationError({"username": "Could not generate a unique username. Try again."})


def _verify_google_token(credential: str) -> dict:
    client_ids: list[str] = list(getattr(settings, "GOOGLE_OAUTH_CLIENT_IDS", []))
    if not client_ids:
        raise serializers.ValidationError({"detail": "Google sign-in is not configured on this server."})

    try:
        payload = google_id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            audience=None,
        )
    except (ValueError, google_auth_exceptions.GoogleAuthError):
        raise serializers.ValidationError({"detail": "Invalid Google credential."}) from None

    audience = str(payload.get("aud") or "").strip()
    if audience not in client_ids:
        raise serializers.ValidationError({"detail": "Google credential audience is not allowed."})

    issuer = str(payload.get("iss") or "").strip()
    if issuer not in {"accounts.google.com", "https://accounts.google.com"}:
        raise serializers.ValidationError({"detail": "Google credential issuer is invalid."})

    email = str(payload.get("email") or "").strip().lower()
    if not email:
        raise serializers.ValidationError({"detail": "Google account email is missing."})

    if not _coerce_bool(payload.get("email_verified")):
        raise serializers.ValidationError({"detail": "Google account email is not verified."})

    payload["email"] = email
    payload["sub"] = str(payload.get("sub") or "").strip()
    if not payload["sub"]:
        raise serializers.ValidationError({"detail": "Google credential subject is missing."})
    return payload


def _is_discord_auth_enabled() -> bool:
    from dashboards.models import PlatformSetting

    return bool(PlatformSetting.singleton().discord_auth_enabled)


def _assert_discord_auth_enabled() -> None:
    if not _is_discord_auth_enabled():
        raise serializers.ValidationError({"detail": "Discord login is currently disabled by admin."})


def _safe_send_welcome_email(user: User) -> None:
    try:
        sent = send_welcome_email(user)
        if not sent:
            logger.warning("welcome email not sent for user_id=%s email=%s", user.id, user.email)
    except Exception:  # noqa: BLE001
        logger.exception("welcome email dispatch failed for user_id=%s email=%s", user.id, user.email)


def _record_login_device(request, user: User) -> None:
    if request is None:
        return

    device_id = _resolve_device_id(request)
    user_agent = request.META.get("HTTP_USER_AGENT", "")[:300]
    ip_address = get_client_ip(request)
    location = resolve_ip_location(ip_address)

    existing_count = LoginDevice.objects.filter(user=user).count()
    device, created = LoginDevice.objects.get_or_create(
        user=user,
        device_id=device_id,
        defaults={
            "user_agent": user_agent,
            "last_ip": ip_address or None,
            "last_location": location,
        },
    )
    if not created:
        device.user_agent = user_agent
        device.last_ip = ip_address or None
        device.last_location = location
        device.save(update_fields=["user_agent", "last_ip", "last_location", "last_seen_at"])
        return

    if existing_count > 0:
        send_new_device_alert_email(
            user,
            ip_address=ip_address or "Unknown",
            location=location,
            user_agent=user_agent or "Unknown user agent",
        )


def _resolve_device_id(request) -> str:
    device_id = (
        request.META.get("HTTP_X_DEVICE_ID")
        or request.data.get("device_id")
        or request.META.get("HTTP_USER_AGENT", "")[:120]
        or "unknown-device"
    )
    return str(device_id).strip()[:128]


def _referral_source(request) -> tuple[str | None, str | None]:
    if request is None:
        return None, None
    return get_client_ip(request) or None, _resolve_device_id(request)


def issue_auth_payload(user: User) -> dict:
    token = RefreshToken.for_user(user)
    token["role"] = user.role
    token["username"] = user.username
    access = token.access_token
    access["role"] = user.role
    access["username"] = user.username
    return {
        "access": str(access),
        "refresh": str(token),
        "user": {"id": str(user.id), "email": user.email},
        "profile": ProfileSerializer(user).data,
    }


class ProfileSerializer(serializers.ModelSerializer):
    google_connected = serializers.SerializerMethodField()
    facebook_connected = serializers.SerializerMethodField()
    discord_connected = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "display_name",
            "full_name",
            "dob",
            "gender",
            "phone_number",
            "avatar_url",
            "role",
            "bgmi_uid",
            "ff_uid",
            "deposit_balance",
            "winning_balance",
            "wallet_balance",
            "is_email_verified",
            "google_connected",
            "google_email",
            "google_linked_at",
            "facebook_connected",
            "facebook_email",
            "facebook_linked_at",
            "discord_connected",
            "discord_email",
            "discord_linked_at",
            "created_at",
            "updated_at",
        ]

    def get_google_connected(self, obj: User) -> bool:
        return bool(obj.google_sub)

    def get_facebook_connected(self, obj: User) -> bool:
        return bool(obj.facebook_id)

    def get_discord_connected(self, obj: User) -> bool:
        return bool(obj.discord_id)


class ProfileUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["username", "display_name", "full_name", "dob", "gender", "phone_number", "avatar_url", "bgmi_uid", "ff_uid"]


class MeSerializer(serializers.Serializer):
    user = serializers.DictField()
    profile = ProfileSerializer()


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    referral_code = serializers.CharField(write_only=True, required=False, allow_blank=True)

    class Meta:
        model = User
        fields = [
            "email",
            "password",
            "username",
            "role",
            "full_name",
            "dob",
            "gender",
            "phone_number",
            "bgmi_uid",
            "ff_uid",
            "referral_code",
        ]

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):
        role = attrs.get("role", User.Role.PLAYER)
        if role == User.Role.PLAYER:
            raise serializers.ValidationError(
                {"detail": "Player registration requires OTP verification. Use /auth/register/request-otp/ first."}
            )
        if role not in PUBLIC_REGISTER_ALLOWED_ROLES:
            raise serializers.ValidationError(
                {
                    "role": (
                        "Only organizer accounts can be self-registered from this endpoint. "
                        "Admin accounts must be provisioned by an existing admin."
                    )
                }
            )
        return attrs

    def create(self, validated_data):
        referral_code = validated_data.pop("referral_code", "")
        source_ip, source_device_id = _referral_source(self.context.get("request"))
        with transaction.atomic():
            user = User.objects.create_user(**validated_data)
            user.is_email_verified = True
            user.email_verified_at = timezone.now()
            user.save(update_fields=["is_email_verified", "email_verified_at", "updated_at"])
            if referral_code:
                try:
                    referral = apply_referral_code(
                        user,
                        referral_code,
                        source_ip=source_ip,
                        source_device_id=source_device_id,
                    )
                    if referral is not None:
                        finalize_referral_for_user_signup(user)
                except ReferralValidationError as exc:
                    raise serializers.ValidationError({"referral_code": str(exc)})
        send_welcome_email(user)
        return user


class RegisterOtpRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    username = serializers.CharField(max_length=150)
    role = serializers.ChoiceField(choices=[User.Role.PLAYER], default=User.Role.PLAYER)
    full_name = serializers.CharField(max_length=200, required=False, allow_blank=True, allow_null=True)
    dob = serializers.DateField(required=False, allow_null=True)
    gender = serializers.ChoiceField(
        choices=[c[0] for c in User.Gender.choices],
        required=False,
        allow_blank=True,
        allow_null=True,
    )
    phone_number = serializers.CharField(max_length=20, required=False, allow_blank=True, allow_null=True)
    bgmi_uid = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    ff_uid = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    referral_code = serializers.CharField(required=False, allow_blank=True)

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Email is already registered.")
        return value

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("Username is already taken.")
        return value

    def create(self, validated_data):
        otp_code = generate_numeric_otp()
        email = validated_data["email"].lower()

        EmailOTP.objects.filter(
            email__iexact=email,
            purpose=EmailOTP.Purpose.REGISTER,
            consumed_at__isnull=True,
        ).delete()

        otp = EmailOTP.objects.create(
            email=email,
            purpose=EmailOTP.Purpose.REGISTER,
            code_hash=hash_secret(otp_code),
            payload={
                "email": email,
                "password_hash": make_password(validated_data["password"]),
                "username": validated_data["username"],
                "role": validated_data.get("role", User.Role.PLAYER),
                "full_name": validated_data.get("full_name") or None,
                "dob": str(validated_data["dob"]) if validated_data.get("dob") else None,
                "gender": validated_data.get("gender") or None,
                "phone_number": validated_data.get("phone_number") or None,
                "bgmi_uid": validated_data.get("bgmi_uid") or None,
                "ff_uid": validated_data.get("ff_uid") or None,
                "referral_code": validated_data.get("referral_code", "").strip(),
            },
            expires_at=otp_expiry_time(),
        )

        send_registration_otp_email(
            email=email,
            otp_code=otp_code,
            expires_minutes=settings.REGISTRATION_OTP_EXPIRY_MINUTES,
        )

        return otp


class RegisterOtpVerifySerializer(serializers.Serializer):
    email = serializers.EmailField()
    otp = serializers.CharField(max_length=8)

    def validate(self, attrs):
        email = attrs["email"].lower()
        otp = attrs["otp"].strip()

        otp_record = (
            EmailOTP.objects.filter(
                email__iexact=email,
                purpose=EmailOTP.Purpose.REGISTER,
                consumed_at__isnull=True,
            )
            .order_by("-created_at")
            .first()
        )
        if otp_record is None or otp_record.is_expired:
            raise serializers.ValidationError({"detail": "OTP expired or not found. Request a new OTP."})
        if otp_record.attempts >= 5:
            raise serializers.ValidationError({"detail": "Too many failed attempts. Request a new OTP."})

        if hash_secret(otp) != otp_record.code_hash:
            otp_record.attempts += 1
            otp_record.save(update_fields=["attempts"])
            raise serializers.ValidationError({"detail": "Invalid OTP."})

        attrs["otp_record"] = otp_record
        return attrs

    def create(self, validated_data):
        otp_record: EmailOTP = validated_data["otp_record"]
        payload = otp_record.payload or {}
        source_ip, source_device_id = _referral_source(self.context.get("request"))

        if User.objects.filter(email__iexact=payload.get("email")).exists():
            raise serializers.ValidationError({"detail": "Email is already registered."})
        if User.objects.filter(username__iexact=payload.get("username")).exists():
            raise serializers.ValidationError({"detail": "Username is already taken."})

        with transaction.atomic():
            user = User(
                email=payload.get("email"),
                username=payload.get("username"),
                role=payload.get("role", User.Role.PLAYER),
                full_name=payload.get("full_name"),
                dob=payload.get("dob") or None,
                gender=payload.get("gender"),
                phone_number=payload.get("phone_number"),
                bgmi_uid=payload.get("bgmi_uid"),
                ff_uid=payload.get("ff_uid"),
            )
            user.password = payload.get("password_hash")
            user.save()
            user.is_email_verified = True
            user.email_verified_at = timezone.now()
            user.save(update_fields=["is_email_verified", "email_verified_at", "updated_at"])

            referral_code = str(payload.get("referral_code") or "").strip()
            if referral_code:
                try:
                    referral = apply_referral_code(
                        user,
                        referral_code,
                        source_ip=source_ip,
                        source_device_id=source_device_id,
                    )
                    if referral is not None:
                        finalize_referral_for_user_signup(user)
                except ReferralValidationError as exc:
                    raise serializers.ValidationError({"referral_code": str(exc)})

            otp_record.consumed_at = timezone.now()
            otp_record.save(update_fields=["consumed_at"])

        send_welcome_email(user)
        return user


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def create(self, validated_data):
        email = validated_data["email"].lower()
        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            return None

        raw_token = generate_secure_token()
        PasswordResetToken.objects.create(
            user=user,
            token_hash=hash_secret(raw_token),
            expires_at=password_reset_expiry_time(),
        )
        reset_url = f"{settings.APP_BASE_URL}/auth/reset-password?token={raw_token}"
        send_password_reset_email(user, reset_url, settings.PASSWORD_RESET_TOKEN_EXPIRY_MINUTES)
        return user


class PasswordResetConfirmSerializer(serializers.Serializer):
    token = serializers.CharField()
    password = serializers.CharField(write_only=True, min_length=8)

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):
        token_hash = hash_secret(attrs["token"])
        reset_token = (
            PasswordResetToken.objects.filter(token_hash=token_hash, used_at__isnull=True)
            .select_related("user")
            .order_by("-created_at")
            .first()
        )
        if reset_token is None or reset_token.is_expired:
            raise serializers.ValidationError({"detail": "Reset link is invalid or expired."})
        attrs["reset_token"] = reset_token
        return attrs

    def save(self, **kwargs):
        reset_token: PasswordResetToken = self.validated_data["reset_token"]
        user = reset_token.user
        user.set_password(self.validated_data["password"])
        user.save(update_fields=["password", "updated_at"])
        reset_token.used_at = timezone.now()
        reset_token.save(update_fields=["used_at"])
        return user


class GoogleAuthSerializer(serializers.Serializer):
    credential = serializers.CharField()
    role = serializers.ChoiceField(choices=sorted(GOOGLE_ALLOWED_ROLES), required=False)
    username = serializers.CharField(max_length=150, required=False, allow_blank=True)
    referral_code = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        payload = _verify_google_token(str(attrs["credential"]).strip())
        role = attrs.get("role")
        if role and role not in GOOGLE_ALLOWED_ROLES:
            raise serializers.ValidationError({"role": "Google sign-in supports player and organizer only."})
        attrs["google_payload"] = payload
        return attrs

    def save(self, **kwargs):
        payload = self.validated_data["google_payload"]
        email = payload["email"]
        google_sub = payload["sub"]
        requested_role = self.validated_data.get("role")
        referral_code = str(self.validated_data.get("referral_code") or "").strip()
        request = self.context.get("request")
        source_ip, source_device_id = _referral_source(request)

        user = User.objects.filter(google_sub=google_sub).first()
        if user is None:
            user = User.objects.filter(email__iexact=email).first()
        created = False
        if user is None:
            with transaction.atomic():
                role = requested_role or User.Role.PLAYER
                display_name = str(payload.get("name") or "").strip() or None
                preferred_username = (
                    str(self.validated_data.get("username") or "").strip()
                    or (display_name or "")
                    or str(email).split("@", 1)[0]
                )
                user = User.objects.create_user(
                    email=email,
                    username=_unique_username(preferred_username),
                    password=secrets.token_urlsafe(24),
                    role=role,
                    display_name=display_name,
                    avatar_url=str(payload.get("picture") or "").strip() or None,
                    google_sub=google_sub,
                    google_email=email,
                    google_linked_at=timezone.now(),
                )
                user.set_unusable_password()
                user.is_email_verified = True
                user.email_verified_at = timezone.now()
                user.save(
                    update_fields=[
                        "password",
                        "is_email_verified",
                        "email_verified_at",
                        "updated_at",
                    ]
                )
                if referral_code:
                    try:
                        referral = apply_referral_code(
                            user,
                            referral_code,
                            source_ip=source_ip,
                            source_device_id=source_device_id,
                        )
                        if referral is not None:
                            finalize_referral_for_user_signup(user)
                    except ReferralValidationError as exc:
                        raise serializers.ValidationError({"referral_code": str(exc)})
            _safe_send_welcome_email(user)
            created = True
        else:
            was_google_linked = bool(user.google_sub)
            if requested_role and user.role != requested_role:
                raise serializers.ValidationError(
                    {"detail": f"This Google account is already linked to a {user.role} profile."}
                )

            if user.google_sub and user.google_sub != google_sub:
                raise serializers.ValidationError(
                    {"detail": "This profile is already linked with a different Google account."}
                )
            updates: list[str] = []
            if user.google_sub != google_sub:
                user.google_sub = google_sub
                updates.append("google_sub")
            if user.google_email != email:
                user.google_email = email
                updates.append("google_email")
            if user.google_linked_at is None:
                user.google_linked_at = timezone.now()
                updates.append("google_linked_at")
            if not user.is_email_verified:
                user.is_email_verified = True
                user.email_verified_at = timezone.now()
                updates.extend(["is_email_verified", "email_verified_at", "updated_at"])
            if not user.display_name:
                inferred_name = str(payload.get("name") or "").strip()
                if inferred_name:
                    user.display_name = inferred_name
                    updates.extend(["display_name", "updated_at"])
            if updates:
                updates.append("updated_at")
                user.save(update_fields=sorted(set(updates)))
            if not was_google_linked and user.google_sub == google_sub:
                _safe_send_welcome_email(user)

        _record_login_device(request, user)
        auth = issue_auth_payload(user)
        auth["created"] = created
        return auth


class GoogleConnectSerializer(serializers.Serializer):
    credential = serializers.CharField()

    def validate(self, attrs):
        payload = _verify_google_token(str(attrs["credential"]).strip())
        attrs["google_payload"] = payload
        return attrs

    def save(self, **kwargs):
        payload = self.validated_data["google_payload"]
        google_sub = payload["sub"]
        google_email = payload["email"]
        user: User = self.context["request"].user

        with transaction.atomic():
            # lock target row and ensure Google identity is not linked elsewhere
            user = User.objects.select_for_update().get(id=user.id)
            owner = User.objects.filter(google_sub=google_sub).exclude(id=user.id).first()
            if owner is not None:
                raise serializers.ValidationError(
                    {"detail": "This Google account is already linked to another user."}
                )

            updates: list[str] = []
            if user.google_sub != google_sub:
                user.google_sub = google_sub
                updates.append("google_sub")
            if user.google_email != google_email:
                user.google_email = google_email
                updates.append("google_email")
            if user.google_linked_at is None:
                user.google_linked_at = timezone.now()
                updates.append("google_linked_at")
            if updates:
                user.save(update_fields=sorted(set([*updates, "updated_at"])))

        return {
            "message": "Google account connected successfully.",
            "user": {"id": str(user.id), "email": user.email},
            "profile": ProfileSerializer(user).data,
        }


class GoogleDisconnectSerializer(serializers.Serializer):
    def save(self, **kwargs):
        user: User = self.context["request"].user

        with transaction.atomic():
            user = User.objects.select_for_update().get(id=user.id)

            if not user.google_sub:
                raise serializers.ValidationError({"detail": "No Google account is linked to this profile."})

            # Safety guard: avoid disconnecting the only sign-in method.
            if not user.has_usable_password():
                raise serializers.ValidationError(
                    {"detail": "Set a password first (via reset password), then disconnect Google."}
                )

            user.google_sub = None
            user.google_email = None
            user.google_linked_at = None
            user.save(update_fields=["google_sub", "google_email", "google_linked_at", "updated_at"])
        return {
            "message": "Google account disconnected successfully.",
            "user": {"id": str(user.id), "email": user.email},
            "profile": ProfileSerializer(user).data,
        }


FACEBOOK_ALLOWED_ROLES = {User.Role.PLAYER, User.Role.ORGANIZER}

_FB_GRAPH_ME = "https://graph.facebook.com/me"
_FB_DEBUG_TOKEN = "https://graph.facebook.com/debug_token"


def _verify_facebook_token(access_token: str) -> dict:
    """Verify a Facebook user access token and return the user's profile data."""
    try:
        resp = http_requests.get(
            _FB_GRAPH_ME,
            params={"fields": "id,name,email,picture", "access_token": access_token},
            timeout=10,
        )
        resp.raise_for_status()
        data = resp.json()
    except (http_requests.RequestException, ValueError) as exc:
        raise serializers.ValidationError({"detail": f"Could not verify Facebook token: {exc}"})

    if "error" in data:
        raise serializers.ValidationError({"detail": data["error"].get("message", "Invalid Facebook token.")})
    if "id" not in data:
        raise serializers.ValidationError({"detail": "Invalid Facebook token response."})

    app_id = getattr(settings, "FACEBOOK_APP_ID", None)
    app_secret = getattr(settings, "FACEBOOK_APP_SECRET", None)
    if app_id and app_secret:
        try:
            debug_resp = http_requests.get(
                _FB_DEBUG_TOKEN,
                params={"input_token": access_token, "access_token": f"{app_id}|{app_secret}"},
                timeout=10,
            )
            debug_resp.raise_for_status()
            debug_data = debug_resp.json().get("data", {})
        except (http_requests.RequestException, ValueError) as exc:
            raise serializers.ValidationError({"detail": f"Could not debug Facebook token: {exc}"})

        if not debug_data.get("is_valid"):
            raise serializers.ValidationError({"detail": "Facebook token is not valid."})
        if str(debug_data.get("app_id")) != str(app_id):
            raise serializers.ValidationError({"detail": "Facebook token was issued for a different app."})

    return data


class FacebookAuthSerializer(serializers.Serializer):
    access_token = serializers.CharField(write_only=True)
    role = serializers.ChoiceField(choices=[r.value for r in FACEBOOK_ALLOWED_ROLES], required=False)
    referral_code = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        token = attrs["access_token"]
        fb_data = _verify_facebook_token(token)

        facebook_id = fb_data["id"]
        facebook_email = fb_data.get("email")
        name = fb_data.get("name", "")
        picture = fb_data.get("picture", {}).get("data", {}).get("url")

        role_value = attrs.get("role", User.Role.PLAYER)
        if role_value not in [r.value for r in FACEBOOK_ALLOWED_ROLES]:
            raise serializers.ValidationError({"role": "Invalid role."})

        attrs["_facebook_id"] = facebook_id
        attrs["_facebook_email"] = facebook_email
        attrs["_name"] = name
        attrs["_picture"] = picture
        attrs["_role"] = role_value
        return attrs

    def save(self, **kwargs):
        facebook_id = self.validated_data["_facebook_id"]
        facebook_email = self.validated_data["_facebook_email"]
        name = self.validated_data["_name"]
        picture = self.validated_data["_picture"]
        role = self.validated_data["_role"]
        referral_code = str(self.validated_data.get("referral_code") or "").strip()
        source_ip, source_device_id = _referral_source(self.context.get("request"))

        with transaction.atomic():
            user = User.objects.filter(facebook_id=facebook_id).first()

            if user is None and facebook_email:
                user = User.objects.filter(email=facebook_email).first()

            if user is None:
                # Create new user
                base_username = re.sub(r"[^a-zA-Z0-9_]", "", name.replace(" ", "_").lower()) or "user"
                username = base_username
                suffix = 1
                while User.objects.filter(username=username).exists():
                    username = f"{base_username}{suffix}"
                    suffix += 1

                user = User(
                    email=facebook_email or f"fb_{facebook_id}@facebook.placeholder",
                    username=username,
                    role=role,
                    display_name=name,
                    avatar_url=picture,
                    facebook_id=facebook_id,
                    facebook_email=facebook_email,
                    facebook_linked_at=timezone.now(),
                    is_email_verified=bool(facebook_email),
                )
                user.set_unusable_password()
                user.save()
                if referral_code:
                    try:
                        referral = apply_referral_code(
                            user,
                            referral_code,
                            source_ip=source_ip,
                            source_device_id=source_device_id,
                        )
                        if referral is not None:
                            finalize_referral_for_user_signup(user)
                    except ReferralValidationError as exc:
                        raise serializers.ValidationError({"referral_code": str(exc)})
            else:
                updates = []
                if user.facebook_id != facebook_id:
                    user.facebook_id = facebook_id
                    updates.append("facebook_id")
                if facebook_email and user.facebook_email != facebook_email:
                    user.facebook_email = facebook_email
                    updates.append("facebook_email")
                if user.facebook_linked_at is None:
                    user.facebook_linked_at = timezone.now()
                    updates.append("facebook_linked_at")
                if picture and not user.avatar_url:
                    user.avatar_url = picture
                    updates.append("avatar_url")
                if updates:
                    user.save(update_fields=sorted(set([*updates, "updated_at"])))

        refresh = RefreshToken.for_user(user)
        refresh["role"] = user.role
        refresh["username"] = user.username
        return {
            "access": str(refresh.access_token),
            "refresh": str(refresh),
            "profile": ProfileSerializer(user).data,
            "user": {"id": str(user.id), "email": user.email},
        }


class FacebookConnectSerializer(serializers.Serializer):
    access_token = serializers.CharField(write_only=True)

    def validate(self, attrs):
        fb_data = _verify_facebook_token(attrs["access_token"])
        attrs["_facebook_id"] = fb_data["id"]
        attrs["_facebook_email"] = fb_data.get("email")
        return attrs

    def save(self, **kwargs):
        facebook_id = self.validated_data["_facebook_id"]
        facebook_email = self.validated_data["_facebook_email"]
        request_user: User = self.context["request"].user

        with transaction.atomic():
            if User.objects.filter(facebook_id=facebook_id).exclude(id=request_user.id).exists():
                raise serializers.ValidationError(
                    {"detail": "This Facebook account is already linked to another user."}
                )

            user = User.objects.select_for_update().get(id=request_user.id)
            updates = ["facebook_id", "facebook_linked_at"]
            user.facebook_id = facebook_id
            user.facebook_linked_at = timezone.now()
            if facebook_email:
                user.facebook_email = facebook_email
                updates.append("facebook_email")
            user.save(update_fields=sorted(set([*updates, "updated_at"])))

        return {
            "message": "Facebook account connected successfully.",
            "user": {"id": str(user.id), "email": user.email},
            "profile": ProfileSerializer(user).data,
        }


class FacebookDisconnectSerializer(serializers.Serializer):
    def save(self, **kwargs):
        user: User = self.context["request"].user

        with transaction.atomic():
            user = User.objects.select_for_update().get(id=user.id)

            if not user.facebook_id:
                raise serializers.ValidationError({"detail": "No Facebook account is linked to this profile."})

            if not user.has_usable_password():
                raise serializers.ValidationError(
                    {"detail": "Set a password first (via reset password), then disconnect Facebook."}
                )

            user.facebook_id = None
            user.facebook_email = None
            user.facebook_linked_at = None
            user.save(update_fields=["facebook_id", "facebook_email", "facebook_linked_at", "updated_at"])

        return {
            "message": "Facebook account disconnected successfully.",
            "user": {"id": str(user.id), "email": user.email},
            "profile": ProfileSerializer(user).data,
        }


_DISCORD_TOKEN_ENDPOINT = "https://discord.com/api/oauth2/token"
_DISCORD_ME_ENDPOINT = "https://discord.com/api/users/@me"


def _normalize_redirect_uri(value: str) -> str:
    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise serializers.ValidationError({"detail": "Discord redirect URI is invalid."})
    normalized_path = parsed.path.rstrip("/") or "/"
    return f"{parsed.scheme}://{parsed.netloc}{normalized_path}"


def _build_allowed_discord_redirects() -> set[str]:
    allowed_raw = list(getattr(settings, "DISCORD_OAUTH_REDIRECT_URIS", []) or [])

    app_base_urls = str(getattr(settings, "APP_BASE_URL", "") or "")
    for base_url in app_base_urls.split(","):
        base = base_url.strip().rstrip("/")
        if base:
            allowed_raw.append(f"{base}/auth/discord-callback.html")

    for cors_origin in getattr(settings, "CORS_ALLOWED_ORIGINS", []) or []:
        origin = str(cors_origin).strip().rstrip("/")
        if origin:
            allowed_raw.append(f"{origin}/auth/discord-callback.html")

    normalized: set[str] = set()
    for redirect_uri in allowed_raw:
        candidate = str(redirect_uri or "").strip()
        if not candidate:
            continue
        normalized.add(_normalize_redirect_uri(candidate))
    return normalized


def _resolve_discord_redirect_uri(redirect_uri: str | None = None) -> str:
    allowed_redirects = _build_allowed_discord_redirects()
    if not allowed_redirects:
        raise serializers.ValidationError({"detail": "Discord redirect URI is not configured on this server."})

    candidate = str(redirect_uri or "").strip().rstrip("/")
    if not candidate:
        # Prefer explicit DISCORD_OAUTH_REDIRECT_URIS[0] when provided.
        configured = list(getattr(settings, "DISCORD_OAUTH_REDIRECT_URIS", []) or [])
        if configured:
            candidate = str(configured[0]).strip()
        else:
            candidate = sorted(allowed_redirects)[0]

    normalized_candidate = _normalize_redirect_uri(candidate)
    if normalized_candidate not in allowed_redirects:
        raise serializers.ValidationError({"detail": "Discord redirect URI is not allowed."})

    return normalized_candidate


def _exchange_discord_code(code: str, redirect_uri: str) -> str:
    client_id = getattr(settings, "DISCORD_CLIENT_ID", "").strip()
    client_secret = getattr(settings, "DISCORD_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        raise serializers.ValidationError({"detail": "Discord sign-in is not configured on this server."})

    try:
        response = http_requests.post(
            _DISCORD_TOKEN_ENDPOINT,
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            timeout=10,
        )
        payload = response.json()
    except (http_requests.RequestException, ValueError) as exc:
        raise serializers.ValidationError({"detail": f"Could not verify Discord code: {exc}"}) from None

    if response.status_code >= 400:
        error_text = payload.get("error_description") or payload.get("error") or "Discord authorization failed."
        raise serializers.ValidationError({"detail": str(error_text)})

    access_token = str(payload.get("access_token") or "").strip()
    if not access_token:
        raise serializers.ValidationError({"detail": "Discord access token is missing."})
    return access_token


def _fetch_discord_profile(access_token: str) -> dict:
    try:
        response = http_requests.get(
            _DISCORD_ME_ENDPOINT,
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=10,
        )
        payload = response.json()
    except (http_requests.RequestException, ValueError) as exc:
        raise serializers.ValidationError({"detail": f"Could not fetch Discord profile: {exc}"}) from None

    if response.status_code >= 400:
        error_text = payload.get("message") or "Discord profile lookup failed."
        raise serializers.ValidationError({"detail": str(error_text)})

    discord_id = str(payload.get("id") or "").strip()
    if not discord_id:
        raise serializers.ValidationError({"detail": "Discord profile id is missing."})

    email = str(payload.get("email") or "").strip().lower()
    if not email:
        raise serializers.ValidationError({"detail": "Discord account email is missing."})
    if not _coerce_bool(payload.get("verified")):
        raise serializers.ValidationError({"detail": "Discord account email is not verified."})

    payload["id"] = discord_id
    payload["email"] = email
    return payload


class DiscordAuthSerializer(serializers.Serializer):
    code = serializers.CharField(write_only=True)
    redirect_uri = serializers.CharField(required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=[r.value for r in DISCORD_ALLOWED_ROLES], required=False)
    referral_code = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        _assert_discord_auth_enabled()
        code = str(attrs.get("code") or "").strip()
        if not code:
            raise serializers.ValidationError({"code": "Authorization code is required."})
        redirect_uri = _resolve_discord_redirect_uri(attrs.get("redirect_uri"))
        access_token = _exchange_discord_code(code, redirect_uri)
        profile = _fetch_discord_profile(access_token)
        attrs["_discord_profile"] = profile
        attrs["_role"] = attrs.get("role", User.Role.PLAYER)
        return attrs

    def save(self, **kwargs):
        profile = self.validated_data["_discord_profile"]
        discord_id = profile["id"]
        discord_email = profile["email"]
        requested_role = self.validated_data["_role"]
        referral_code = str(self.validated_data.get("referral_code") or "").strip()
        request = self.context.get("request")
        source_ip, source_device_id = _referral_source(request)

        user = User.objects.filter(discord_id=discord_id).first()
        if user is None:
            user = User.objects.filter(email__iexact=discord_email).first()

        created = False
        if user is None:
            with transaction.atomic():
                username_seed = str(profile.get("global_name") or profile.get("username") or "").strip() or discord_email.split("@", 1)[0]
                user = User.objects.create_user(
                    email=discord_email,
                    username=_unique_username(username_seed),
                    password=secrets.token_urlsafe(24),
                    role=requested_role,
                    display_name=str(profile.get("global_name") or profile.get("username") or "").strip() or None,
                    discord_id=discord_id,
                    discord_email=discord_email,
                    discord_linked_at=timezone.now(),
                    is_email_verified=True,
                    email_verified_at=timezone.now(),
                )
                user.set_unusable_password()
                user.save(update_fields=["password", "updated_at"])
                if referral_code:
                    try:
                        referral = apply_referral_code(
                            user,
                            referral_code,
                            source_ip=source_ip,
                            source_device_id=source_device_id,
                        )
                        if referral is not None:
                            finalize_referral_for_user_signup(user)
                    except ReferralValidationError as exc:
                        raise serializers.ValidationError({"referral_code": str(exc)})
            _safe_send_welcome_email(user)
            created = True
        else:
            was_discord_linked = bool(user.discord_id)
            if requested_role and user.role != requested_role:
                raise serializers.ValidationError(
                    {"detail": f"This Discord account is already linked to a {user.role} profile."}
                )

            if user.discord_id and user.discord_id != discord_id:
                raise serializers.ValidationError(
                    {"detail": "This profile is already linked with a different Discord account."}
                )
            updates: list[str] = []
            if user.discord_id != discord_id:
                user.discord_id = discord_id
                updates.append("discord_id")
            if user.discord_email != discord_email:
                user.discord_email = discord_email
                updates.append("discord_email")
            if user.discord_linked_at is None:
                user.discord_linked_at = timezone.now()
                updates.append("discord_linked_at")
            if not user.is_email_verified:
                user.is_email_verified = True
                user.email_verified_at = timezone.now()
                updates.extend(["is_email_verified", "email_verified_at"])
            if not user.display_name:
                inferred_name = str(profile.get("global_name") or profile.get("username") or "").strip()
                if inferred_name:
                    user.display_name = inferred_name
                    updates.append("display_name")
            if updates:
                user.save(update_fields=sorted(set([*updates, "updated_at"])))
            if not was_discord_linked and user.discord_id == discord_id:
                _safe_send_welcome_email(user)

        _record_login_device(request, user)
        auth = issue_auth_payload(user)
        auth["created"] = created
        return auth


class DiscordConnectSerializer(serializers.Serializer):
    code = serializers.CharField(write_only=True)
    redirect_uri = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        _assert_discord_auth_enabled()
        code = str(attrs.get("code") or "").strip()
        if not code:
            raise serializers.ValidationError({"code": "Authorization code is required."})
        redirect_uri = _resolve_discord_redirect_uri(attrs.get("redirect_uri"))
        access_token = _exchange_discord_code(code, redirect_uri)
        profile = _fetch_discord_profile(access_token)
        attrs["_discord_profile"] = profile
        return attrs

    def save(self, **kwargs):
        profile = self.validated_data["_discord_profile"]
        discord_id = profile["id"]
        discord_email = profile["email"]
        request_user: User = self.context["request"].user

        with transaction.atomic():
            if User.objects.filter(discord_id=discord_id).exclude(id=request_user.id).exists():
                raise serializers.ValidationError(
                    {"detail": "This Discord account is already linked to another user."}
                )

            user = User.objects.select_for_update().get(id=request_user.id)
            updates = ["discord_id", "discord_linked_at"]
            user.discord_id = discord_id
            user.discord_linked_at = timezone.now()
            if discord_email:
                user.discord_email = discord_email
                updates.append("discord_email")
            user.save(update_fields=sorted(set([*updates, "updated_at"])))

        return {
            "message": "Discord account connected successfully.",
            "user": {"id": str(user.id), "email": user.email},
            "profile": ProfileSerializer(user).data,
        }


class DiscordDisconnectSerializer(serializers.Serializer):
    def save(self, **kwargs):
        user: User = self.context["request"].user

        with transaction.atomic():
            user = User.objects.select_for_update().get(id=user.id)

            if not user.discord_id:
                raise serializers.ValidationError({"detail": "No Discord account is linked to this profile."})

            if not user.has_usable_password():
                raise serializers.ValidationError(
                    {"detail": "Set a password first (via reset password), then disconnect Discord."}
                )

            user.discord_id = None
            user.discord_email = None
            user.discord_linked_at = None
            user.save(update_fields=["discord_id", "discord_email", "discord_linked_at", "updated_at"])

        return {
            "message": "Discord account disconnected successfully.",
            "user": {"id": str(user.id), "email": user.email},
            "profile": ProfileSerializer(user).data,
        }


class LoginSerializer(TokenObtainPairSerializer):
    username_field = User.EMAIL_FIELD

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["role"] = user.role
        token["username"] = user.username
        return token

    def validate(self, attrs):
        email = attrs.get("email")
        password = attrs.get("password")
        request = self.context.get("request")
        user = authenticate(request=request, email=email, password=password)

        if user is None:
            raise serializers.ValidationError("Invalid email or password.")
        if user.role in {User.Role.PLAYER, User.Role.CAPTAIN} and not user.is_email_verified:
            raise serializers.ValidationError("Email is not verified. Complete OTP verification first.")

        _record_login_device(request, user)

        data = super().validate(attrs)
        data["profile"] = ProfileSerializer(user).data
        data["user"] = {"id": str(user.id), "email": user.email}
        return data
