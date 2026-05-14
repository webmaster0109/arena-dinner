from __future__ import annotations

from datetime import datetime, timezone as dt_timezone

from rest_framework import serializers


class WebPushSubscribeSerializer(serializers.Serializer):
    endpoint = serializers.CharField(max_length=500)
    expiration_time = serializers.IntegerField(required=False, allow_null=True)
    keys = serializers.DictField(child=serializers.CharField(), allow_empty=False)

    def validate_endpoint(self, value: str) -> str:
        endpoint = value.strip()
        if not endpoint.startswith("https://"):
            raise serializers.ValidationError("Push endpoint must use HTTPS.")
        return endpoint

    def validate_keys(self, value: dict) -> dict:
        p256dh = str(value.get("p256dh") or "").strip()
        auth = str(value.get("auth") or "").strip()
        if not p256dh or not auth:
            raise serializers.ValidationError("Push subscription keys are required.")
        return {"p256dh": p256dh, "auth": auth}

    def validated_expiration_datetime(self):
        timestamp = self.validated_data.get("expiration_time")
        if not timestamp:
            return None
        try:
            return datetime.fromtimestamp(int(timestamp) / 1000, tz=dt_timezone.utc)
        except (TypeError, ValueError, OSError):
            return None


class WebPushUnsubscribeSerializer(serializers.Serializer):
    endpoint = serializers.CharField(max_length=500, required=False, allow_blank=True)
