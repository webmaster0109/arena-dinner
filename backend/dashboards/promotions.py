from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

from django.db import models
from django.db import transaction as db_transaction
from django.utils import timezone
from rest_framework import serializers

from tournaments.models import Transaction

from .models import PromoCode, PromoRedemption


@dataclass(frozen=True, slots=True)
class PromoApplication:
    promo: PromoCode | None
    code: str | None
    original_amount: int
    discount_amount: int
    bonus_amount: int
    campaign_type: str | None
    amount_unit: str | None = None
    message: str | None = None

    @property
    def final_amount(self) -> int:
        return max(0, self.original_amount - self.discount_amount)

    def metadata(self, *, amount_unit: str) -> dict:
        if self.promo is None:
            return {}
        return {
            "promo_id": str(self.promo.id),
            "promo_code": self.code,
            "promo_campaign_type": self.campaign_type,
            "promo_discount_amount": self.discount_amount,
            "promo_bonus_amount": self.bonus_amount,
            "promo_original_amount": self.original_amount,
            "promo_final_amount": self.final_amount,
            "promo_amount_unit": amount_unit,
        }


def normalize_promo_code(value: object) -> str:
    return str(value or "").strip().upper()


def _rupees_to_unit(amount_rupees: int, *, amount_unit: str) -> int:
    amount_rupees = max(0, int(amount_rupees or 0))
    return amount_rupees * 100 if amount_unit == "paise" else amount_rupees


def _user_redemption_count(user, promo: PromoCode) -> int:
    return PromoRedemption.objects.filter(user=user, promo=promo).count()


def _successful_topup_count(user) -> int:
    return Transaction.objects.filter(
        user=user,
        type=Transaction.Type.DEPOSIT,
        status=Transaction.Status.SUCCESS,
    ).count()


def build_promo_application(
    *,
    user,
    code: object,
    campaign_type: str,
    original_amount: int,
    amount_unit: str,
) -> PromoApplication:
    normalized = normalize_promo_code(code)
    original_amount = max(0, int(original_amount or 0))
    if not normalized:
        return PromoApplication(
            promo=None,
            code=None,
            original_amount=original_amount,
            discount_amount=0,
            bonus_amount=0,
            campaign_type=None,
            amount_unit=amount_unit,
        )
    if amount_unit not in {"paise", "rupees"}:
        raise serializers.ValidationError("Invalid promo amount unit.")

    promo = PromoCode.objects.filter(code=normalized).first()
    if promo is None:
        raise serializers.ValidationError("Promo code was not found.")
    if not promo.is_active:
        raise serializers.ValidationError("Promo code is not active.")
    if promo.campaign_type != campaign_type:
        raise serializers.ValidationError("Promo code is not valid for this payment.")

    now = timezone.now()
    if promo.starts_at and promo.starts_at > now:
        raise serializers.ValidationError("Promo code is not active yet.")
    if promo.ends_at and promo.ends_at < now:
        raise serializers.ValidationError("Promo code has expired.")
    if promo.total_usage_limit and promo.redemptions.count() >= int(promo.total_usage_limit):
        raise serializers.ValidationError("Promo code usage limit has been reached.")
    if promo.per_user_limit and _user_redemption_count(user, promo) >= int(promo.per_user_limit):
        raise serializers.ValidationError("You have already used this promo code.")

    min_order = _rupees_to_unit(promo.min_order_amount, amount_unit=amount_unit)
    if min_order and original_amount < min_order:
        raise serializers.ValidationError("Order amount is below the minimum required for this promo code.")

    if promo.campaign_type == PromoCode.CampaignType.FIRST_TOPUP_BONUS and _successful_topup_count(user) > 0:
        raise serializers.ValidationError("This promo code is only valid for your first wallet top-up.")

    discount_amount = 0
    if promo.discount_value > 0:
        if promo.discount_type == PromoCode.DiscountType.PERCENTAGE:
            percent = min(100, int(promo.discount_value))
            discount_amount = int(
                (Decimal(original_amount) * Decimal(percent) / Decimal("100")).quantize(
                    Decimal("1"),
                    rounding=ROUND_HALF_UP,
                )
            )
            cap = _rupees_to_unit(promo.max_discount_amount, amount_unit=amount_unit)
            if cap:
                discount_amount = min(discount_amount, cap)
        else:
            discount_amount = _rupees_to_unit(promo.discount_value, amount_unit=amount_unit)

    discount_amount = min(max(0, discount_amount), original_amount)
    bonus_amount = _rupees_to_unit(promo.bonus_amount, amount_unit=amount_unit)

    if discount_amount <= 0 and bonus_amount <= 0:
        raise serializers.ValidationError("Promo code has no applicable discount or bonus.")

    return PromoApplication(
        promo=promo,
        code=normalized,
        original_amount=original_amount,
        discount_amount=discount_amount,
        bonus_amount=bonus_amount,
        campaign_type=promo.campaign_type,
        amount_unit=amount_unit,
        message="Promo code applied.",
    )


def build_promo_application_for_campaigns(
    *,
    user,
    code: object,
    campaign_types: set[str],
    original_amount: int,
    amount_unit: str,
) -> PromoApplication:
    normalized = normalize_promo_code(code)
    if not normalized:
        return PromoApplication(
            promo=None,
            code=None,
            original_amount=max(0, int(original_amount or 0)),
            discount_amount=0,
            bonus_amount=0,
            campaign_type=None,
            amount_unit=amount_unit,
        )
    promo = PromoCode.objects.filter(code=normalized).only("campaign_type").first()
    if promo is None:
        raise serializers.ValidationError("Promo code was not found.")
    if promo.campaign_type not in campaign_types:
        raise serializers.ValidationError("Promo code is not valid for this payment.")
    return build_promo_application(
        user=user,
        code=normalized,
        campaign_type=promo.campaign_type,
        original_amount=original_amount,
        amount_unit=amount_unit,
    )


def build_active_campaign_application(
    *,
    user,
    campaign_type: str,
    original_amount: int,
    amount_unit: str,
) -> PromoApplication:
    if amount_unit not in {"paise", "rupees"}:
        raise serializers.ValidationError("Invalid promo amount unit.")

    now = timezone.now()
    queryset = PromoCode.objects.filter(
        campaign_type=campaign_type,
        is_active=True,
    ).filter(
        models.Q(starts_at__isnull=True) | models.Q(starts_at__lte=now),
        models.Q(ends_at__isnull=True) | models.Q(ends_at__gte=now),
    ).order_by("-created_at")

    for promo in queryset[:20]:
        if promo.total_usage_limit and promo.redemptions.count() >= int(promo.total_usage_limit):
            continue
        if promo.per_user_limit and _user_redemption_count(user, promo) >= int(promo.per_user_limit):
            continue
        try:
            return build_promo_application(
                user=user,
                code=promo.code,
                campaign_type=campaign_type,
                original_amount=original_amount,
                amount_unit=amount_unit,
            )
        except serializers.ValidationError:
            continue

    return PromoApplication(
        promo=None,
        code=None,
        original_amount=max(0, int(original_amount or 0)),
        discount_amount=0,
        bonus_amount=0,
        campaign_type=None,
        amount_unit=amount_unit,
    )


def promo_application_from_metadata(metadata: dict | None) -> PromoApplication:
    data = dict(metadata or {})
    promo_id = data.get("promo_id")
    if not promo_id:
        return PromoApplication(
            promo=None,
            code=None,
            original_amount=int(data.get("promo_original_amount") or 0),
            discount_amount=0,
            bonus_amount=0,
            campaign_type=None,
            amount_unit=str(data.get("promo_amount_unit") or "paise"),
        )
    promo = PromoCode.objects.filter(id=promo_id).first()
    if promo is None:
        return PromoApplication(
            promo=None,
            code=None,
            original_amount=int(data.get("promo_original_amount") or 0),
            discount_amount=0,
            bonus_amount=0,
            campaign_type=None,
            amount_unit=str(data.get("promo_amount_unit") or "paise"),
        )
    return PromoApplication(
        promo=promo,
        code=str(data.get("promo_code") or promo.code),
        original_amount=int(data.get("promo_original_amount") or 0),
        discount_amount=int(data.get("promo_discount_amount") or 0),
        bonus_amount=int(data.get("promo_bonus_amount") or 0),
        campaign_type=str(data.get("promo_campaign_type") or promo.campaign_type),
        amount_unit=str(data.get("promo_amount_unit") or "paise"),
        message="Promo code applied.",
    )


def finalize_promo_redemption(
    *,
    application: PromoApplication,
    user,
    transaction: Transaction | None,
    metadata: dict | None = None,
) -> PromoRedemption | None:
    if application.promo is None:
        return None

    with db_transaction.atomic():
        promo = PromoCode.objects.select_for_update().get(id=application.promo.id)
        if promo.total_usage_limit and PromoRedemption.objects.filter(promo=promo).count() >= int(promo.total_usage_limit):
            raise serializers.ValidationError("Promo code usage limit has been reached.")
        if promo.per_user_limit and PromoRedemption.objects.filter(user=user, promo=promo).count() >= int(promo.per_user_limit):
            raise serializers.ValidationError("You have already used this promo code.")

        return PromoRedemption.objects.create(
            promo=promo,
            user=user,
            transaction=transaction,
            campaign_type=promo.campaign_type,
            code=promo.code,
            original_amount=application.original_amount,
            discount_amount=application.discount_amount,
            bonus_amount=application.bonus_amount,
            metadata={**application.metadata(amount_unit=application.amount_unit or "paise"), **(metadata or {})},
        )
