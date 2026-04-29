"""
Thin helpers for caching the per-user unread notification count in Redis.
Kept in its own module so both signals.py and views.py can import without
creating circular dependencies.
"""
from django.core.cache import cache

_UNREAD_TTL = 3600  # 1 hour


def _unread_key(user_id: object) -> str:
    return f"notif_unread:{user_id}"


def get_unread_count(user_id: object) -> int:
    from .models import Notification

    key = _unread_key(user_id)
    cached = cache.get(key)
    if cached is not None:
        return int(cached)
    count = Notification.objects.filter(user_id=user_id, is_read=False).count()
    cache.set(key, count, _UNREAD_TTL)
    return count


def invalidate_unread_cache(user_id: object) -> None:
    cache.delete(_unread_key(user_id))
