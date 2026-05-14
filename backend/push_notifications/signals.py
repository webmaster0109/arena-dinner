from __future__ import annotations

import logging

from django.db.models.signals import post_save
from django.dispatch import receiver

from tournaments.models import Notification

from .services import queue_web_push_for_notification_ids

logger = logging.getLogger(__name__)


@receiver(post_save, sender=Notification)
def on_notification_created(sender, instance: Notification, created: bool, **kwargs):
    if not created:
        return
    try:
        queue_web_push_for_notification_ids([instance.id])
    except Exception:  # noqa: BLE001
        logger.exception("failed to queue web push for notification=%s", instance.id)
