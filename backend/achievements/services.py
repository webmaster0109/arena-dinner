from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from accounts.models import User
from accounts.wallets import credit_wallet
from kyc.models import KYCProfile, PhoneVerification
from referrals.models import Referral, SeasonPassClaim, SeasonPassTier, build_referral_progress
from tournaments.models import MatchResult, Notification, PrizeDistributionEntry, Registration, Team, TeamMember, Transaction

from .models import AchievementDefinition, DailyActivity, UserAchievement, XPEvent


SUCCESSFUL_REFERRAL_STATUSES = {Referral.Status.CONFIRMED, Referral.Status.REWARDED}
LEVEL_XP = 1000


class AchievementClaimError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class AchievementSpec:
    code: str
    title: str
    description: str
    category: str
    trigger: str
    target_value: int
    xp_reward: int
    wallet_reward: int = 0
    wallet_bucket: str = AchievementDefinition.WalletBucket.DEPOSIT
    badge_tier: str = AchievementDefinition.BadgeTier.BRONZE
    sort_order: int = 100


ACHIEVEMENT_CATALOG: tuple[AchievementSpec, ...] = (
    AchievementSpec(
        code="daily_streak_3",
        title="3 Day Streak",
        description="Checked in for 3 consecutive days.",
        category=AchievementDefinition.Category.STREAK,
        trigger=AchievementDefinition.Trigger.DAILY_STREAK,
        target_value=3,
        xp_reward=150,
        badge_tier=AchievementDefinition.BadgeTier.BRONZE,
        sort_order=10,
    ),
    AchievementSpec(
        code="daily_streak_7",
        title="7 Day Streak",
        description="Checked in for 7 consecutive days.",
        category=AchievementDefinition.Category.STREAK,
        trigger=AchievementDefinition.Trigger.DAILY_STREAK,
        target_value=7,
        xp_reward=400,
        wallet_reward=2500,
        badge_tier=AchievementDefinition.BadgeTier.SILVER,
        sort_order=20,
    ),
    AchievementSpec(
        code="first_tournament",
        title="Arena Debut",
        description="Registered for the first tournament.",
        category=AchievementDefinition.Category.TOURNAMENT,
        trigger=AchievementDefinition.Trigger.FIRST_TOURNAMENT,
        target_value=1,
        xp_reward=100,
        sort_order=30,
    ),
    AchievementSpec(
        code="top_10_finish",
        title="Top 10 Finish",
        description="Finished inside the top 10.",
        category=AchievementDefinition.Category.TOURNAMENT,
        trigger=AchievementDefinition.Trigger.TOP_10_FINISH,
        target_value=1,
        xp_reward=250,
        badge_tier=AchievementDefinition.BadgeTier.SILVER,
        sort_order=40,
    ),
    AchievementSpec(
        code="first_win",
        title="First Win",
        description="Won a recorded match or tournament prize distribution.",
        category=AchievementDefinition.Category.TOURNAMENT,
        trigger=AchievementDefinition.Trigger.FIRST_WIN,
        target_value=1,
        xp_reward=600,
        wallet_reward=5000,
        wallet_bucket=AchievementDefinition.WalletBucket.WINNING,
        badge_tier=AchievementDefinition.BadgeTier.GOLD,
        sort_order=50,
    ),
    AchievementSpec(
        code="invite_3",
        title="Squad Builder I",
        description="Brought 3 unique players to the platform.",
        category=AchievementDefinition.Category.REFERRAL,
        trigger=AchievementDefinition.Trigger.SUCCESSFUL_INVITES,
        target_value=3,
        xp_reward=300,
        badge_tier=AchievementDefinition.BadgeTier.BRONZE,
        sort_order=60,
    ),
    AchievementSpec(
        code="invite_5",
        title="Squad Builder II",
        description="Brought 5 unique players to the platform.",
        category=AchievementDefinition.Category.REFERRAL,
        trigger=AchievementDefinition.Trigger.SUCCESSFUL_INVITES,
        target_value=5,
        xp_reward=600,
        badge_tier=AchievementDefinition.BadgeTier.SILVER,
        sort_order=70,
    ),
    AchievementSpec(
        code="profile_verified",
        title="Verified Profile",
        description="Secured the account with verified identity signals.",
        category=AchievementDefinition.Category.VERIFICATION,
        trigger=AchievementDefinition.Trigger.PROFILE_VERIFIED,
        target_value=1,
        xp_reward=200,
        badge_tier=AchievementDefinition.BadgeTier.SILVER,
        sort_order=80,
    ),
)


def ensure_achievement_definitions() -> list[AchievementDefinition]:
    definitions: list[AchievementDefinition] = []
    for spec in ACHIEVEMENT_CATALOG:
        definition, _ = AchievementDefinition.objects.update_or_create(
            code=spec.code,
            defaults={
                "title": spec.title,
                "description": spec.description,
                "category": spec.category,
                "trigger": spec.trigger,
                "target_value": spec.target_value,
                "xp_reward": spec.xp_reward,
                "wallet_reward": spec.wallet_reward,
                "wallet_bucket": spec.wallet_bucket,
                "badge_tier": spec.badge_tier,
                "sort_order": spec.sort_order,
                "is_active": True,
            },
        )
        definitions.append(definition)
    return definitions


def _user_team_ids(user: User) -> list:
    captain_team_ids = Team.objects.filter(captain=user).values_list("id", flat=True)
    member_team_ids = TeamMember.objects.filter(user=user).values_list("team_id", flat=True)
    return list({*captain_team_ids, *member_team_ids})


def _current_daily_streak(user: User) -> int:
    today = timezone.localdate()
    dates = list(
        DailyActivity.objects.filter(user=user, activity_date__lte=today)
        .order_by("-activity_date")
        .values_list("activity_date", flat=True)[:90]
    )
    if not dates:
        return 0
    if dates[0] < today - timedelta(days=1):
        return 0

    streak = 0
    expected = dates[0]
    for activity_date in dates:
        if activity_date == expected:
            streak += 1
            expected = expected - timedelta(days=1)
        elif activity_date < expected:
            break
    return streak


def _profile_verified(user: User) -> int:
    kyc_verified = KYCProfile.objects.filter(user=user, status=KYCProfile.Status.VERIFIED).exists()
    phone_verified = PhoneVerification.objects.filter(user=user, status=PhoneVerification.Status.VERIFIED).exists()
    return int(bool(user.is_email_verified and (phone_verified or kyc_verified)))


def _achievement_metrics(user: User) -> dict[str, int]:
    team_ids = _user_team_ids(user)
    registration_count = Registration.objects.filter(team_id__in=team_ids).exclude(
        approval_status=Registration.ApprovalStatus.REJECTED
    ).count()
    match_win_count = (
        MatchResult.objects.filter(team_id__in=team_ids, placement=1).values("match_id").distinct().count()
    )
    prize_win_count = PrizeDistributionEntry.objects.filter(user=user, position=1).count()
    match_top_10_count = (
        MatchResult.objects.filter(team_id__in=team_ids, placement__lte=10).values("match_id").distinct().count()
    )
    prize_top_10_count = PrizeDistributionEntry.objects.filter(user=user, position__lte=10).count()
    successful_invites = Referral.objects.filter(referrer=user, status__in=SUCCESSFUL_REFERRAL_STATUSES).count()

    return {
        AchievementDefinition.Trigger.DAILY_STREAK: _current_daily_streak(user),
        AchievementDefinition.Trigger.FIRST_TOURNAMENT: registration_count,
        AchievementDefinition.Trigger.FIRST_WIN: max(match_win_count, prize_win_count),
        AchievementDefinition.Trigger.TOP_10_FINISH: max(match_top_10_count, prize_top_10_count),
        AchievementDefinition.Trigger.SUCCESSFUL_INVITES: successful_invites,
        AchievementDefinition.Trigger.PROFILE_VERIFIED: _profile_verified(user),
    }


@transaction.atomic
def evaluate_user_achievements(user: User) -> list[UserAchievement]:
    definitions = ensure_achievement_definitions()
    metrics = _achievement_metrics(user)
    now = timezone.now()

    for definition in definitions:
        current = int(metrics.get(definition.trigger, 0) or 0)
        target = max(1, int(definition.target_value or 1))
        clamped_current = min(current, target)
        unlocked = clamped_current >= target

        achievement, created = UserAchievement.objects.get_or_create(
            user=user,
            definition=definition,
            defaults={
                "progress_current": clamped_current,
                "progress_target": target,
                "status": UserAchievement.Status.UNLOCKED if unlocked else UserAchievement.Status.LOCKED,
                "unlocked_at": now if unlocked else None,
                "metadata": {"source_metric": definition.trigger},
            },
        )
        if created:
            continue

        update_fields = []
        if achievement.progress_current != clamped_current:
            achievement.progress_current = clamped_current
            update_fields.append("progress_current")
        if achievement.progress_target != target:
            achievement.progress_target = target
            update_fields.append("progress_target")
        if achievement.status != UserAchievement.Status.CLAIMED:
            next_status = UserAchievement.Status.UNLOCKED if unlocked else UserAchievement.Status.LOCKED
            if achievement.status != next_status:
                achievement.status = next_status
                update_fields.append("status")
            if unlocked and achievement.unlocked_at is None:
                achievement.unlocked_at = now
                update_fields.append("unlocked_at")
        if update_fields:
            update_fields.append("updated_at")
            achievement.save(update_fields=update_fields)

    return list(
        UserAchievement.objects.filter(user=user, definition__is_active=True)
        .select_related("definition")
        .order_by("definition__sort_order", "definition__title")
    )


def _xp_payload(user: User) -> dict:
    total_xp = int(XPEvent.objects.filter(user=user).aggregate(total=Sum("amount")).get("total") or 0)
    level = (total_xp // LEVEL_XP) + 1
    current_level_xp = total_xp % LEVEL_XP
    return {
        "total": total_xp,
        "level": level,
        "current_level_xp": current_level_xp,
        "next_level_xp": LEVEL_XP,
        "progress_percent": round((current_level_xp / LEVEL_XP) * 100),
    }


def _daily_streak_payload(user: User) -> dict:
    today = timezone.localdate()
    latest = DailyActivity.objects.filter(user=user).order_by("-activity_date").first()
    return {
        "current": _current_daily_streak(user),
        "checked_in_today": DailyActivity.objects.filter(user=user, activity_date=today).exists(),
        "last_check_in_date": latest.activity_date.isoformat() if latest else None,
    }


def _season_pass_payload(user: User) -> dict:
    progress = build_referral_progress(user)
    total_tiers = SeasonPassTier.objects.filter(is_active=True).count()
    completed_tiers = SeasonPassClaim.objects.filter(user=user, status=SeasonPassClaim.Status.CREDITED).count()
    return {
        **progress,
        "total_tiers": total_tiers,
        "completed_tiers": completed_tiers,
    }


def _serialize_achievement(achievement: UserAchievement) -> dict:
    definition = achievement.definition
    target = max(1, int(achievement.progress_target or definition.target_value or 1))
    current = min(int(achievement.progress_current or 0), target)
    return {
        "id": str(achievement.id),
        "code": definition.code,
        "title": definition.title,
        "description": definition.description,
        "category": definition.category,
        "trigger": definition.trigger,
        "badge_tier": definition.badge_tier,
        "target_value": int(definition.target_value or 1),
        "xp_reward": int(definition.xp_reward or 0),
        "wallet_reward": int(definition.wallet_reward or 0),
        "wallet_bucket": definition.wallet_bucket,
        "progress_current": current,
        "progress_target": target,
        "progress_percent": round((current / target) * 100),
        "status": achievement.status,
        "unlocked_at": achievement.unlocked_at.isoformat() if achievement.unlocked_at else None,
        "claimed_at": achievement.claimed_at.isoformat() if achievement.claimed_at else None,
        "xp_awarded": int(achievement.xp_awarded or 0),
        "wallet_awarded": int(achievement.wallet_awarded or 0),
    }


def build_achievement_overview(user: User) -> dict:
    achievements = evaluate_user_achievements(user)
    serialized = [_serialize_achievement(item) for item in achievements]
    return {
        "xp": _xp_payload(user),
        "daily_streak": _daily_streak_payload(user),
        "summary": {
            "total": len(serialized),
            "locked": sum(1 for item in serialized if item["status"] == UserAchievement.Status.LOCKED),
            "unlocked": sum(1 for item in serialized if item["status"] == UserAchievement.Status.UNLOCKED),
            "claimed": sum(1 for item in serialized if item["status"] == UserAchievement.Status.CLAIMED),
            "claimable_wallet": sum(
                int(item["wallet_reward"] or 0)
                for item in serialized
                if item["status"] == UserAchievement.Status.UNLOCKED
            ),
            "claimable_xp": sum(
                int(item["xp_reward"] or 0)
                for item in serialized
                if item["status"] == UserAchievement.Status.UNLOCKED
            ),
        },
        "season_pass": _season_pass_payload(user),
        "achievements": serialized,
    }


@transaction.atomic
def record_daily_check_in(user: User, *, source: str = "dashboard") -> tuple[bool, dict]:
    source_value = str(source or "dashboard").strip()[:40] or "dashboard"
    _, created = DailyActivity.objects.get_or_create(
        user=user,
        activity_date=timezone.localdate(),
        defaults={"source": source_value},
    )
    return created, build_achievement_overview(user)


@transaction.atomic
def claim_achievement_reward(user: User, code: str) -> dict:
    normalized_code = str(code or "").strip().lower()
    if not normalized_code:
        raise AchievementClaimError("Achievement code is required.")

    evaluate_user_achievements(user)

    achievement = (
        UserAchievement.objects.select_for_update()
        .select_related("definition")
        .filter(user=user, definition__code=normalized_code, definition__is_active=True)
        .first()
    )
    if achievement is None:
        raise AchievementClaimError("Achievement was not found.")
    if achievement.status == UserAchievement.Status.LOCKED:
        raise AchievementClaimError("Achievement is not unlocked yet.")
    if achievement.status == UserAchievement.Status.CLAIMED:
        return {"claimed": False, "already_claimed": True, "achievement": _serialize_achievement(achievement)}

    definition = achievement.definition
    now = timezone.now()
    external_reference = f"achievement:{achievement.id}"

    if definition.xp_reward > 0:
        XPEvent.objects.get_or_create(
            idempotency_key=f"achievement:{user.id}:{definition.code}:xp",
            defaults={
                "user": user,
                "amount": int(definition.xp_reward),
                "reason": f"achievement:{definition.code}",
                "source_model": "achievements.UserAchievement",
                "source_id": str(achievement.id),
                "metadata": {"achievement_code": definition.code, "title": definition.title},
            },
        )

    if definition.wallet_reward > 0:
        credit_wallet(
            user,
            amount=int(definition.wallet_reward),
            bucket=definition.wallet_bucket,
            idempotency_key=f"achievement:{user.id}:{definition.code}:wallet",
            external_reference=external_reference,
            source_model="achievements.UserAchievement",
            source_id=str(achievement.id),
            metadata={"achievement_code": definition.code, "title": definition.title},
        )
        Transaction.objects.get_or_create(
            user=user,
            external_reference=external_reference,
            defaults={
                "tournament": None,
                "type": Transaction.Type.ACHIEVEMENT_REWARD,
                "status": Transaction.Status.SUCCESS,
                "amount": int(definition.wallet_reward),
                "description": f"Achievement reward: {definition.title}",
                "metadata": {"achievement_code": definition.code, "achievement_id": str(achievement.id)},
            },
        )

    achievement.status = UserAchievement.Status.CLAIMED
    achievement.claimed_at = now
    achievement.xp_awarded = int(definition.xp_reward or 0)
    achievement.wallet_awarded = int(definition.wallet_reward or 0)
    achievement.save(update_fields=["status", "claimed_at", "xp_awarded", "wallet_awarded", "updated_at"])

    Notification.objects.create(
        user=user,
        type=Notification.Kind.PRIZE if definition.wallet_reward else Notification.Kind.SUCCESS,
        category=Notification.Category.REWARD,
        title="Achievement claimed",
        message=f"{definition.title} reward claimed.",
        action_url="/dashboard/achievements",
        metadata={"achievement_code": definition.code, "achievement_id": str(achievement.id)},
    )

    return {"claimed": True, "already_claimed": False, "achievement": _serialize_achievement(achievement)}
