import secrets
import string
import uuid

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import models, transaction

from accounts.wallets import credit_wallet
from tournaments.models import Transaction
from .services import enforce_referral_velocity_limits, validate_referral


def generate_referral_code() -> str:
    alphabet = string.ascii_uppercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(8))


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


class Referral(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        CONFIRMED = "confirmed", "Confirmed"
        REWARDED = "rewarded", "Rewarded"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    referrer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sent_referrals")
    referee = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="received_referral")
    referral_code = models.ForeignKey(ReferralCode, on_delete=models.CASCADE, related_name="referrals")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    reward_amount = models.IntegerField(default=0)
    source_ip = models.GenericIPAddressField(blank=True, null=True)
    source_device_id = models.CharField(max_length=128, blank=True, null=True)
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
        ]
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(referrer=models.F("referee")),
                name="referral_referrer_not_referee",
            ),
        ]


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
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="season_claims")
    tier = models.ForeignKey(SeasonPassTier, on_delete=models.CASCADE, related_name="claims")
    reward_amount = models.IntegerField()
    claimed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "tier"], name="unique_user_tier_claim"),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.tier_id}"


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

    # Lock users in deterministic order to avoid lock-order deadlocks.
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
    code.total_uses = models.F("total_uses") + 1
    code.save(update_fields=["total_uses"])
    code.refresh_from_db(fields=["total_uses"])
    return referral


def claim_tier_for_user(user, tier: SeasonPassTier) -> tuple[bool, str | None]:
    confirmed_count = Referral.objects.filter(
        referrer=user,
        status__in=[Referral.Status.CONFIRMED, Referral.Status.REWARDED],
    ).count()

    if confirmed_count < tier.required_referrals:
        return False, "Not enough confirmed referrals to claim this tier."

    if SeasonPassClaim.objects.filter(user=user, tier=tier).exists():
        return False, "Tier already claimed."

    SeasonPassClaim.objects.create(user=user, tier=tier, reward_amount=tier.reward_amount)
    user.refresh_from_db(fields=["deposit_balance", "winning_balance", "wallet_balance"])
    credit_wallet(user, amount=tier.reward_amount, bucket="deposit")

    Transaction.objects.create(
        user=user,
        tournament=None,
        type=Transaction.Type.REFERRAL_BONUS,
        amount=tier.reward_amount,
        description=f"Season pass reward: {tier.title}",
    )
    return True, None
