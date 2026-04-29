from __future__ import annotations

from collections.abc import Hashable
from datetime import timedelta

from django.apps import apps
from django.conf import settings
from django.utils import timezone


class ReferralValidationError(ValueError):
    pass


def _node_id(node) -> Hashable:
    return getattr(node, "id", node)


def has_referral_cycle(*, referrer, referred) -> bool:
    """
    Detect whether adding edge referrer -> referred creates/contains a cycle.
    """
    Referral = apps.get_model("referrals", "Referral")

    referrer_id = _node_id(referrer)
    referred_id = _node_id(referred)
    current_id = referrer_id
    visited: set[Hashable] = set()

    while current_id:
        if current_id in visited:
            return True
        visited.add(current_id)

        if current_id == referred_id:
            return True

        current_id = (
            Referral.objects.filter(referee_id=current_id)
            .values_list("referrer_id", flat=True)
            .first()
        )

    return False


def validate_referral(*, referrer, referred) -> None:
    referrer_id = _node_id(referrer)
    referred_id = _node_id(referred)

    if referrer_id == referred_id:
        raise ReferralValidationError("Self-referral is not allowed.")
    if has_referral_cycle(referrer=referrer_id, referred=referred_id):
        raise ReferralValidationError("Referral cycle detected.")


def enforce_referral_velocity_limits(*, source_ip: str | None, source_device_id: str | None) -> None:
    Referral = apps.get_model("referrals", "Referral")
    window_start = timezone.now() - timedelta(hours=24)

    max_per_ip = int(getattr(settings, "REFERRAL_MAX_PER_IP_24H", 12) or 0)
    max_per_device = int(getattr(settings, "REFERRAL_MAX_PER_DEVICE_24H", 5) or 0)

    if source_ip and max_per_ip > 0:
        ip_count = Referral.objects.filter(source_ip=source_ip, created_at__gte=window_start).count()
        if ip_count >= max_per_ip:
            raise ReferralValidationError("Too many referrals from this IP. Try again later.")

    if source_device_id and max_per_device > 0:
        device_count = Referral.objects.filter(
            source_device_id=source_device_id,
            created_at__gte=window_start,
        ).count()
        if device_count >= max_per_device:
            raise ReferralValidationError("Too many referrals from this device. Try again later.")
