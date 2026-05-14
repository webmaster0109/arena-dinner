from __future__ import annotations

import json
import logging
from collections import defaultdict
from typing import Iterable

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from tournaments.models import Notification

from .models import WebPushDelivery, WebPushSubscription

logger = logging.getLogger(__name__)


def web_push_is_configured() -> bool:
    return bool(
        getattr(settings, "WEB_PUSH_ENABLED", False)
        and getattr(settings, "WEB_PUSH_VAPID_PUBLIC_KEY", "")
        and getattr(settings, "WEB_PUSH_VAPID_PRIVATE_KEY", "")
    )


def safe_action_url(notification: Notification) -> str:
    explicit_url = str(notification.action_url or "").strip()
    if explicit_url.startswith("/") and not explicit_url.startswith("//"):
        return explicit_url

    category = str(notification.category or Notification.Category.GENERAL)
    role = getattr(notification.user, "role", "")
    if category == Notification.Category.TICKET_REPLY:
        return "/admin/support" if role == "admin" else "/dashboard/help-center"
    if category in {Notification.Category.PAYMENT_STATUS, Notification.Category.WITHDRAWAL_STATUS, Notification.Category.REWARD}:
        return "/dashboard/wallet"
    if category in {Notification.Category.TOURNAMENT_START, Notification.Category.MATCH_UPDATE}:
        return "/dashboard/tournaments"
    return "/dashboard"


def build_web_push_payload(notification: Notification) -> dict:
    return {
        "notification_id": str(notification.id),
        "type": notification.type,
        "category": notification.category,
        "title": str(notification.title or "ArenaDinner"),
        "body": str(notification.message or ""),
        "url": safe_action_url(notification),
        "tag": f"notification:{notification.id}",
        "icon": getattr(settings, "WEB_PUSH_DEFAULT_ICON", "/vite.svg"),
        "badge": getattr(settings, "WEB_PUSH_DEFAULT_BADGE", "/vite.svg"),
        "created_at": notification.created_at.isoformat() if notification.created_at else None,
        "metadata": notification.metadata or {},
    }


def queue_web_push_for_notifications(notifications: Iterable[Notification]) -> int:
    notification_ids = [item.id for item in notifications if getattr(item, "id", None)]
    return queue_web_push_for_notification_ids(notification_ids)


def queue_web_push_for_notification_ids(notification_ids: Iterable) -> int:
    ids = [item for item in notification_ids if item]
    if not ids or not web_push_is_configured():
        return 0

    def _after_commit():
        queued = create_web_push_deliveries(ids)
        if queued <= 0:
            return
        try:
            from .tasks import deliver_web_push_notifications

            deliver_web_push_notifications.delay(notification_ids=[str(item) for item in ids])
        except Exception:  # noqa: BLE001
            logger.exception("failed to enqueue web push delivery task")

    transaction.on_commit(_after_commit)
    return len(ids)


def create_web_push_deliveries(notification_ids: Iterable) -> int:
    ids = [item for item in notification_ids if item]
    if not ids or not web_push_is_configured():
        return 0

    notifications = list(
        Notification.objects.filter(id__in=ids)
        .select_related("user")
        .only("id", "user_id", "user__role")
    )
    if not notifications:
        return 0

    user_ids = {item.user_id for item in notifications}
    subscriptions = list(
        WebPushSubscription.objects.filter(user_id__in=user_ids, is_active=True)
        .only("id", "user_id")
        .order_by("-updated_at")
    )
    if not subscriptions:
        return 0

    by_user: dict[object, list[WebPushSubscription]] = defaultdict(list)
    for subscription in subscriptions:
        by_user[subscription.user_id].append(subscription)

    rows: list[WebPushDelivery] = []
    for notification in notifications:
        for subscription in by_user.get(notification.user_id, []):
            rows.append(WebPushDelivery(notification=notification, subscription=subscription))

    if not rows:
        return 0

    created = WebPushDelivery.objects.bulk_create(rows, ignore_conflicts=True, batch_size=500)
    return len(created)


def deliver_pending_web_pushes(*, notification_ids: Iterable[str] | None = None, limit: int = 500) -> dict:
    if not web_push_is_configured():
        return {"sent": 0, "failed": 0, "expired": 0, "skipped": True}

    try:
        from pywebpush import WebPushException, webpush
    except Exception as exc:  # noqa: BLE001
        logger.exception("pywebpush is not installed")
        return {"sent": 0, "failed": 0, "expired": 0, "error": str(exc)}

    queryset = (
        WebPushDelivery.objects.select_related("notification", "notification__user", "subscription")
        .filter(status=WebPushDelivery.Status.PENDING, subscription__is_active=True)
        .order_by("created_at")
    )
    if notification_ids:
        queryset = queryset.filter(notification_id__in=list(notification_ids))

    sent = failed = expired = 0
    deliveries = list(queryset[: max(1, min(int(limit or 500), 1000))])
    vapid_claims = {"sub": settings.WEB_PUSH_VAPID_SUBJECT}
    ttl = int(getattr(settings, "WEB_PUSH_TTL_SECONDS", 3600) or 3600)

    for delivery in deliveries:
        subscription = delivery.subscription
        delivery.attempts += 1
        try:
            response = webpush(
                subscription_info={
                    "endpoint": subscription.endpoint,
                    "keys": {
                        "p256dh": subscription.p256dh,
                        "auth": subscription.auth,
                    },
                },
                data=json.dumps(build_web_push_payload(delivery.notification), default=str),
                vapid_private_key=settings.WEB_PUSH_VAPID_PRIVATE_KEY,
                vapid_claims=vapid_claims,
                ttl=ttl,
            )
        except WebPushException as exc:
            status_code = getattr(getattr(exc, "response", None), "status_code", None)
            now = timezone.now()
            is_expired = status_code in {404, 410}
            delivery.status = WebPushDelivery.Status.EXPIRED if is_expired else WebPushDelivery.Status.FAILED
            delivery.response_status = status_code
            delivery.error_message = str(exc)[:255]
            delivery.failed_at = now
            delivery.save(update_fields=["status", "attempts", "response_status", "error_message", "failed_at", "updated_at"])

            subscription.failure_count = int(subscription.failure_count or 0) + 1
            subscription.last_failure_at = now
            subscription.last_error = str(exc)[:255]
            if is_expired:
                subscription.is_active = False
                expired += 1
            else:
                failed += 1
            subscription.save(update_fields=["failure_count", "last_failure_at", "last_error", "is_active", "updated_at"])
        except Exception as exc:  # noqa: BLE001
            now = timezone.now()
            delivery.status = WebPushDelivery.Status.FAILED
            delivery.error_message = str(exc)[:255]
            delivery.failed_at = now
            delivery.save(update_fields=["status", "attempts", "error_message", "failed_at", "updated_at"])

            subscription.failure_count = int(subscription.failure_count or 0) + 1
            subscription.last_failure_at = now
            subscription.last_error = str(exc)[:255]
            subscription.save(update_fields=["failure_count", "last_failure_at", "last_error", "updated_at"])
            failed += 1
        else:
            now = timezone.now()
            delivery.status = WebPushDelivery.Status.SENT
            delivery.response_status = getattr(response, "status_code", None)
            delivery.sent_at = now
            delivery.error_message = None
            delivery.save(update_fields=["status", "attempts", "response_status", "sent_at", "error_message", "updated_at"])

            subscription.failure_count = 0
            subscription.last_success_at = now
            subscription.last_error = None
            subscription.save(update_fields=["failure_count", "last_success_at", "last_error", "updated_at"])
            sent += 1

    return {"sent": sent, "failed": failed, "expired": expired, "skipped": False}
