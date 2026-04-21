from __future__ import annotations

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from config.email_events import (
    send_new_device_alert_email,
    send_password_reset_email,
    send_registration_otp_email,
    send_welcome_email,
)
from referrals.models import apply_referral_code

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
        user = User.objects.create_user(**validated_data)
        user.is_email_verified = True
        user.email_verified_at = timezone.now()
        user.save(update_fields=["is_email_verified", "email_verified_at", "updated_at"])
        if referral_code:
            apply_referral_code(user, referral_code)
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

        if User.objects.filter(email__iexact=payload.get("email")).exists():
            raise serializers.ValidationError({"detail": "Email is already registered."})
        if User.objects.filter(username__iexact=payload.get("username")).exists():
            raise serializers.ValidationError({"detail": "Username is already taken."})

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
            apply_referral_code(user, referral_code)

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

        self._record_login_device(request, user)

        data = super().validate(attrs)
        data["profile"] = ProfileSerializer(user).data
        data["user"] = {"id": str(user.id), "email": user.email}
        return data

    def _record_login_device(self, request, user: User):
        if request is None:
            return

        device_id = (
            request.META.get("HTTP_X_DEVICE_ID")
            or request.data.get("device_id")
            or request.META.get("HTTP_USER_AGENT", "")[:120]
            or "unknown-device"
        )
        device_id = str(device_id).strip()[:128]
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
