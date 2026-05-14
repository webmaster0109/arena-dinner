from __future__ import annotations

import secrets
import string
import uuid

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, models, transaction
from django.db.models import F, Q
from django.utils import timezone

from accounts.wallets import credit_wallet
from tournaments.models import Transaction
from .services import enforce_referral_velocity_limits, validate_referral


def generate_referral_code() -> str:
    alphabet = string.ascii_uppercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(8))


def normalize_referral_phone(value: str | None) -> str | None:
    if not value:
        return None
    digits = "".join(ch for ch in str(value) if ch.isdigit())
    if not digits:
        return None
    if len(digits) == 12 and digits.startswith("91"):
        return digits[2:]
    return digits


class ReferralCode(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="referral_code")
    code = models.CharField(max_length=16, unique=True)
    total_uses = models.PositiveIntegerField(default=0)
    total_rewards_earned = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    @classmethod
    def get_or_create_for_user(cls, user):
        code_obj = cls.objects.filter(user=user).first()
        if code_obj:
            return code_obj

        while True:
            code = generate_referral_code()
            if not cls.objects.filter(code=code).exists():
                return cls.objects.create(user=user, code=code)

    def __str__(self):
        return self.code


class SeasonPassTier(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tier_number = models.PositiveIntegerField(unique=True)
    required_referrals = models.PositiveIntegerField()
    reward_amount = models.IntegerField()
    title = models.CharField(max_length=120)
    description = models.TextField(blank=True, null=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["tier_number"]

    def __str__(self):
        return self.title


class SeasonPassClaim(models.Model):
    class Status(models.TextChoices):
        CREDITED = "credited", "Credited"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="season_claims")
    tier = models.ForeignKey(SeasonPassTier, on_delete=models.CASCADE, related_name="claims")
    reward_amount = models.IntegerField()
    cycle_index = models.PositiveIntegerField(default=1)
    required_invites = models.PositiveIntegerField(default=0)
    invites_count = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.CREDITED)
    metadata = models.JSONField(default=dict, blank=True)
    claimed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "tier"], name="unique_user_tier_claim"),
        ]
        ordering = ["claimed_at"]

    def __str__(self):
        return f"{self.user_id}:{self.tier_id}:{self.status}"


class Referral(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        REWARDED = "rewarded", "Rewarded"
        INVALID = "invalid", "Invalid"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    referrer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sent_referrals")
    referee = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="received_referral")
    referral_code = models.ForeignKey(ReferralCode, on_delete=models.CASCADE, related_name="referrals")
    milestone_claim = models.ForeignKey(
        SeasonPassClaim,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="counted_referrals",
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    reward_amount = models.IntegerField(default=0)
    source_ip = models.GenericIPAddressField(blank=True, null=True)
    source_device_id = models.CharField(max_length=128, blank=True, null=True)
    referee_email_snapshot = models.EmailField(blank=True, null=True)
    referee_phone_normalized = models.CharField(max_length=20, blank=True, null=True)
    invalid_reason = models.CharField(max_length=120, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    confirmed_at = models.DateTimeField(blank=True, null=True)
    rewarded_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["referrer", "-created_at"], name="referral_referrer_created_idx"),
            models.Index(fields=["status", "-created_at"], name="referral_status_created_idx"),
            models.Index(fields=["source_ip", "-created_at"], name="referral_src_ip_created_idx"),
            models.Index(fields=["source_device_id", "-created_at"], name="referral_src_dev_created_idx"),
            models.Index(fields=["referrer", "status", "milestone_claim"], name="referral_progress_idx"),
            models.Index(fields=["referee_email_snapshot"], name="ref_email_snapshot_idx"),
            models.Index(fields=["referee_phone_normalized"], name="ref_phone_snapshot_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(referrer=models.F("referee")),
                name="referral_referrer_not_referee",
            ),
            models.UniqueConstraint(
                fields=["referee_email_snapshot"],
                condition=Q(status__in=["confirmed", "rewarded"]),
                name="ref_conf_email_uniq",
            ),
            models.UniqueConstraint(
                fields=["referee_phone_normalized"],
                condition=Q(status__in=["confirmed", "rewarded"], referee_phone_normalized__isnull=False),
                name="ref_conf_phone_uniq",
            ),
        ]


def _active_tiers():
    return list(SeasonPassTier.objects.filter(is_active=True).order_by("tier_number"))


@transaction.atomic
def apply_referral_code(
    referee,
    code_value: str,
    *,
    source_ip: str | None = None,
    source_device_id: str | None = None,
) -> Referral | None:
    normalized_code = code_value.strip().upper()
    if not normalized_code:
        return None

    User = get_user_model()
    code = (
        ReferralCode.objects.select_for_update()
        .select_related("user")
        .filter(code=normalized_code)
        .first()
    )
    if not code:
        return None

    lock_ids = sorted([code.user_id, referee.id], key=str)
    list(User.objects.select_for_update().filter(id__in=lock_ids).order_by("id").values_list("id", flat=True))

    if Referral.objects.select_for_update().filter(referee=referee).exists():
        return None

    enforce_referral_velocity_limits(source_ip=source_ip, source_device_id=source_device_id)
    validate_referral(referrer=code.user, referred=referee)

    referral = Referral.objects.create(
        referrer=code.user,
        referee=referee,
        referral_code=code,
        status=Referral.Status.PENDING,
        source_ip=source_ip or None,
        source_device_id=(str(source_device_id).strip()[:128] if source_device_id else None),
    )
    code.total_uses = F("total_uses") + 1
    code.save(update_fields=["total_uses"])
    code.refresh_from_db(fields=["total_uses"])
    return referral


def _mark_invalid_referral(referral: Referral, reason: str, email_snapshot: str | None, phone_snapshot: str | None):
    referral.status = Referral.Status.INVALID
    referral.invalid_reason = reason[:120]
    referral.referee_email_snapshot = email_snapshot
    referral.referee_phone_normalized = phone_snapshot
    referral.confirmed_at = None
    referral.rewarded_at = None
    referral.save(
        update_fields=[
            "status",
            "invalid_reason",
            "referee_email_snapshot",
            "referee_phone_normalized",
            "confirmed_at",
            "rewarded_at",
        ]
    )


@transaction.atomic
def process_referral_milestones_for_user(user) -> list[SeasonPassClaim]:
    User = get_user_model()
    user = User.objects.select_for_update().get(id=getattr(user, "id", user))
    tiers = _active_tiers()
    if not tiers:
        return []

    created_claims: list[SeasonPassClaim] = []
    now = timezone.now()

    for tier in tiers:
        if SeasonPassClaim.objects.filter(user=user, tier=tier).exists():
            continue

        confirmed_unclaimed = (
            Referral.objects.select_for_update()
            .filter(
                referrer=user,
                status=Referral.Status.CONFIRMED,
                milestone_claim__isnull=True,
            )
            .order_by("confirmed_at", "created_at", "id")
        )
        available = confirmed_unclaimed.count()
        if available < tier.required_referrals:
            break

        selected = list(confirmed_unclaimed[: tier.required_referrals])
        from dashboards.models import PromoCode
        from dashboards.promotions import build_active_campaign_application, finalize_promo_redemption

        promo_application = build_active_campaign_application(
            user=user,
            campaign_type=PromoCode.CampaignType.REFERRAL_CAMPAIGN,
            original_amount=tier.reward_amount,
            amount_unit="paise",
        )
        promo_reward_amount = (
            promo_application.discount_amount + promo_application.bonus_amount
            if promo_application.promo is not None
            else 0
        )
        total_reward_amount = int(tier.reward_amount or 0) + int(promo_reward_amount or 0)
        claim = SeasonPassClaim.objects.create(
            user=user,
            tier=tier,
            reward_amount=total_reward_amount,
            cycle_index=(SeasonPassClaim.objects.filter(user=user).count() + 1),
            required_invites=tier.required_referrals,
            invites_count=tier.required_referrals,
            status=SeasonPassClaim.Status.CREDITED,
            metadata={
                "auto_unlocked": True,
                "base_reward_amount": int(tier.reward_amount or 0),
                "promo_reward_amount": int(promo_reward_amount or 0),
                **promo_application.metadata(amount_unit="paise"),
            },
        )
        selected_ids = [entry.id for entry in selected]
        Referral.objects.filter(id__in=selected_ids).update(
            status=Referral.Status.REWARDED,
            rewarded_at=now,
            reward_amount=total_reward_amount,
            milestone_claim=claim,
            invalid_reason=None,
        )

        code = ReferralCode.get_or_create_for_user(user)
        code.total_rewards_earned = F("total_rewards_earned") + total_reward_amount
        code.save(update_fields=["total_rewards_earned"])
        code.refresh_from_db(fields=["total_rewards_earned"])

        credit_wallet(
            user,
            amount=total_reward_amount,
            bucket="deposit",
            idempotency_key=f"referral-milestone-{claim.id}",
            external_reference=f"referral-milestone:{claim.id}",
            source_model="referrals.SeasonPassClaim",
            source_id=str(claim.id),
            metadata={
                "tier_id": str(tier.id),
                "tier_number": tier.tier_number,
                "title": tier.title,
                "required_referrals": tier.required_referrals,
                "base_reward_amount": int(tier.reward_amount or 0),
                "promo_reward_amount": int(promo_reward_amount or 0),
                **promo_application.metadata(amount_unit="paise"),
            },
        )

        reward_tx = Transaction.objects.create(
            user=user,
            tournament=None,
            type=Transaction.Type.REFERRAL_BONUS,
            status=Transaction.Status.SUCCESS,
            amount=total_reward_amount,
            description=f"Referral milestone reward: {tier.title}",
            external_reference=f"referral-milestone:{claim.id}",
            metadata={
                "tier_id": str(tier.id),
                "tier_number": tier.tier_number,
                "claim_id": str(claim.id),
                "base_reward_amount": int(tier.reward_amount or 0),
                "promo_reward_amount": int(promo_reward_amount or 0),
                **promo_application.metadata(amount_unit="paise"),
            },
        )
        if promo_application.promo is not None:
            finalize_promo_redemption(
                application=promo_application,
                user=user,
                transaction=reward_tx,
                metadata={"claim_id": str(claim.id), "purpose": "referral_campaign"},
            )
        created_claims.append(claim)

    return created_claims


@transaction.atomic
def finalize_referral_for_user_signup(referee) -> Referral | None:
    referral = (
        Referral.objects.select_for_update()
        .select_related("referee", "referrer", "referral_code")
        .filter(referee=referee)
        .first()
    )
    if referral is None:
        return None

    if referral.status == Referral.Status.INVALID:
        return referral

    email_snapshot = (referral.referee.email or "").strip().lower() or None
    phone_snapshot = normalize_referral_phone(referral.referee.phone_number)

    duplicate_lookup = Referral.objects.select_for_update().filter(
        status__in=[Referral.Status.CONFIRMED, Referral.Status.REWARDED]
    ).exclude(id=referral.id)

    if email_snapshot and duplicate_lookup.filter(referee_email_snapshot__iexact=email_snapshot).exists():
        _mark_invalid_referral(referral, "duplicate_email", email_snapshot, phone_snapshot)
        return referral

    if phone_snapshot and duplicate_lookup.filter(referee_phone_normalized=phone_snapshot).exists():
        _mark_invalid_referral(referral, "duplicate_phone", email_snapshot, phone_snapshot)
        return referral

    if referral.status not in {Referral.Status.CONFIRMED, Referral.Status.REWARDED}:
        referral.referee_email_snapshot = email_snapshot
        referral.referee_phone_normalized = phone_snapshot
        referral.status = Referral.Status.CONFIRMED
        referral.confirmed_at = timezone.now()
        referral.invalid_reason = None
        try:
            referral.save(
                update_fields=[
                    "referee_email_snapshot",
                    "referee_phone_normalized",
                    "status",
                    "confirmed_at",
                    "invalid_reason",
                ]
            )
        except IntegrityError:
            _mark_invalid_referral(referral, "duplicate_identity", email_snapshot, phone_snapshot)
            return referral

    process_referral_milestones_for_user(referral.referrer_id)
    referral.refresh_from_db()
    return referral


def build_referral_progress(user) -> dict:
    tiers = _active_tiers()
    claims = (
        SeasonPassClaim.objects.filter(user=user, status=SeasonPassClaim.Status.CREDITED)
        .select_related("tier")
        .order_by("tier__tier_number")
    )
    claimed_tier_ids = {str(claim.tier_id) for claim in claims}

    remaining_pool = Referral.objects.filter(
        referrer=user,
        status=Referral.Status.CONFIRMED,
        milestone_claim__isnull=True,
    ).count()

    next_tier = next((tier for tier in tiers if str(tier.id) not in claimed_tier_ids), None)
    if next_tier is None:
        return {
            "current_level": None,
            "completed_invites": 0,
            "required_invites": 0,
            "remaining_invites": 0,
            "current_reward_amount": 0,
            "all_levels_completed": True,
            "level_index": len(tiers),
        }

    completed_invites = min(remaining_pool, next_tier.required_referrals)
    remaining_invites = max(next_tier.required_referrals - completed_invites, 0)
    return {
        "current_level": {
            "id": str(next_tier.id),
            "tier_number": next_tier.tier_number,
            "title": next_tier.title,
            "description": next_tier.description,
        },
        "completed_invites": completed_invites,
        "required_invites": next_tier.required_referrals,
        "remaining_invites": remaining_invites,
        "current_reward_amount": int(next_tier.reward_amount or 0),
        "all_levels_completed": False,
        "level_index": int(next_tier.tier_number),
    }
