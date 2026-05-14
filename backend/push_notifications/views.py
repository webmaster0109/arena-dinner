from __future__ import annotations

from django.conf import settings
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from tournaments.models import Notification

from .models import WebPushSubscription
from .serializers import WebPushSubscribeSerializer, WebPushUnsubscribeSerializer
from .services import web_push_is_configured


class PushNotificationConfigView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        active_count = WebPushSubscription.objects.filter(user=request.user, is_active=True).count()
        return Response(
            {
                "enabled": web_push_is_configured(),
                "public_key": settings.WEB_PUSH_VAPID_PUBLIC_KEY if web_push_is_configured() else "",
                "active_subscription_count": active_count,
            }
        )


class PushNotificationSubscribeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        if not web_push_is_configured():
            return Response(
                {"detail": "Web Push is not configured on this server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        serializer = WebPushSubscribeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        keys = data["keys"]

        subscription, _ = WebPushSubscription.objects.update_or_create(
            endpoint=data["endpoint"],
            defaults={
                "user": request.user,
                "p256dh": keys["p256dh"],
                "auth": keys["auth"],
                "expiration_time": serializer.validated_expiration_datetime(),
                "user_agent": str(request.META.get("HTTP_USER_AGENT") or "")[:300] or None,
                "device_id": str(request.headers.get("X-Device-ID") or "")[:128] or None,
                "is_active": True,
                "last_error": None,
            },
        )
        return Response(
            {
                "ok": True,
                "subscription": {
                    "id": str(subscription.id),
                    "endpoint": subscription.endpoint,
                    "is_active": subscription.is_active,
                },
            },
            status=status.HTTP_201_CREATED,
        )


class PushNotificationUnsubscribeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = WebPushUnsubscribeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        endpoint = str(serializer.validated_data.get("endpoint") or "").strip()

        queryset = WebPushSubscription.objects.filter(user=request.user, is_active=True)
        if endpoint:
            queryset = queryset.filter(endpoint=endpoint)
        updated = queryset.update(is_active=False)
        return Response({"ok": True, "updated": updated})


class PushNotificationTestView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        if not web_push_is_configured():
            return Response(
                {"detail": "Web Push is not configured on this server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        notification = Notification.objects.create(
            user=request.user,
            type=Notification.Kind.INFO,
            category=Notification.Category.ACCOUNT,
            title="Push notifications enabled",
            message="Browser push notifications are active for this account.",
            action_url="/dashboard",
        )
        return Response({"ok": True, "notification_id": str(notification.id)})
