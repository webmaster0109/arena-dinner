from __future__ import annotations

import re

from rest_framework import serializers

from .models import KYCAuditLog, KYCProfile

PAN_REGEX = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
AADHAAR_REGEX = re.compile(r"^\d{12}$")


class KYCProfileSerializer(serializers.ModelSerializer):
    """Safe read-only representation — never exposes full Aadhaar or PAN."""

    class Meta:
        model = KYCProfile
        fields = [
            "id",
            "status",
            "pan_number",
            "pan_name",
            "pan_dob",
            "pan_verified_at",
            "aadhaar_number_last4",
            "aadhaar_name",
            "aadhaar_dob",
            "aadhaar_verified_at",
            "review_note",
            "reviewed_at",
            "rejection_reason",
            "rejected_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class KYCAuditLogSerializer(serializers.ModelSerializer):
    actor_username = serializers.CharField(source="actor.username", read_only=True, default=None)

    class Meta:
        model = KYCAuditLog
        fields = ["id", "from_status", "to_status", "note", "actor_username", "created_at"]
        read_only_fields = fields


# ------------------------------------------------------------------
# Input serializers (validated before hitting the service)
# ------------------------------------------------------------------

class PANSubmitSerializer(serializers.Serializer):
    pan_number = serializers.CharField(max_length=10, min_length=10)

    def validate_pan_number(self, value: str) -> str:
        upper = value.strip().upper()
        if not PAN_REGEX.match(upper):
            raise serializers.ValidationError(
                "Invalid PAN. Format must be ABCDE1234F (5 letters, 4 digits, 1 letter)."
            )
        return upper


class AadhaarOTPRequestSerializer(serializers.Serializer):
    aadhaar_number = serializers.CharField(max_length=12, min_length=12)

    def validate_aadhaar_number(self, value: str) -> str:
        clean = re.sub(r"\s", "", value.strip())
        if not AADHAAR_REGEX.match(clean):
            raise serializers.ValidationError("Aadhaar number must be exactly 12 digits.")
        return clean


class AadhaarOTPVerifySerializer(serializers.Serializer):
    otp = serializers.CharField(max_length=6, min_length=4)

    def validate_otp(self, value: str) -> str:
        clean = value.strip()
        if not clean.isdigit():
            raise serializers.ValidationError("OTP must contain digits only.")
        return clean


class AdminKYCActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["approve", "reject"])
    note = serializers.CharField(max_length=500, required=False, allow_blank=True)
