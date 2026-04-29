from __future__ import annotations

import re
import secrets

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
from referrals.models import apply_referral_code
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
USERNAME_SANITIZER = re.compile(r"[^a-zA-Z0-9_.+-]+")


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
    return payload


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
    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "display_name",
            "phone_number",
            "avatar_url",
            "role",
            "bgmi_uid",
            "ff_uid",
            "deposit_balance",
            "winning_balance",
            "wallet_balance",
            "is_email_verified",
            "created_at",
            "updated_at",
        ]


class ProfileUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["username", "display_name", "phone_number", "avatar_url", "bgmi_uid", "ff_uid"]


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
                    apply_referral_code(
                        user,
                        referral_code,
                        source_ip=source_ip,
                        source_device_id=source_device_id,
                    )
                except ReferralValidationError as exc:
                    raise serializers.ValidationError({"referral_code": str(exc)})
        send_welcome_email(user)
        return user


class RegisterOtpRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    username = serializers.CharField(max_length=150)
    role = serializers.ChoiceField(choices=[User.Role.PLAYER], default=User.Role.PLAYER)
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
                    apply_referral_code(
                        user,
                        referral_code,
                        source_ip=source_ip,
                        source_device_id=source_device_id,
                    )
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
        requested_role = self.validated_data.get("role")
        referral_code = str(self.validated_data.get("referral_code") or "").strip()
        request = self.context.get("request")
        source_ip, source_device_id = _referral_source(request)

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
                        apply_referral_code(
                            user,
                            referral_code,
                            source_ip=source_ip,
                            source_device_id=source_device_id,
                        )
                    except ReferralValidationError as exc:
                        raise serializers.ValidationError({"referral_code": str(exc)})
            send_welcome_email(user)
            created = True
        else:
            if requested_role and user.role != requested_role:
                raise serializers.ValidationError(
                    {"detail": f"This Google account is already linked to a {user.role} profile."}
                )
            updates: list[str] = []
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
                user.save(update_fields=sorted(set(updates)))

        _record_login_device(request, user)
        auth = issue_auth_payload(user)
        auth["created"] = created
        return auth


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
