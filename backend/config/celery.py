from __future__ import annotations

import os

try:
    from celery import Celery
except Exception:  # noqa: BLE001
    Celery = None  # type: ignore[assignment]


if Celery is not None:
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    app = Celery("config")
    app.config_from_object("django.conf:settings", namespace="CELERY")
    app.autodiscover_tasks()
else:
    app = None
