from __future__ import annotations

from celery import shared_task

from .services import deliver_pending_web_pushes


@shared_task(
    name="push_notifications.deliver_web_push_notifications",
    bind=True,
    max_retries=3,
    default_retry_delay=5,
    ignore_result=True,
)
def deliver_web_push_notifications(self, *, notification_ids: list[str] | None = None, limit: int = 500) -> dict:
    result = deliver_pending_web_pushes(notification_ids=notification_ids, limit=limit)
    if result.get("failed", 0) > 0:
        raise self.retry(exc=RuntimeError("Some web push deliveries failed."))
    return result
