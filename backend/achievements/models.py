from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class AchievementDefinition(models.Model):
    class Category(models.TextChoices):
        STREAK = "streak", "Streak"
        TOURNAMENT = "tournament", "Tournament"
        REFERRAL = "referral", "Referral"
        VERIFICATION = "verification", "Verification"
        SEASON = "season", "Season"

    class Trigger(models.TextChoices):
        DAILY_STREAK = "daily_streak", "Daily Streak"
        FIRST_TOURNAMENT = "first_tournament", "First Tournament"
        FIRST_WIN = "first_win", "First Win"
        TOP_10_FINISH = "top_10_finish", "Top 10 Finish"
        SUCCESSFUL_INVITES = "successful_invites", "Successful Invites"
        PROFILE_VERIFIED = "profile_verified", "Profile Verified"

    class BadgeTier(models.TextChoices):
        BRONZE = "bronze", "Bronze"
        SILVER = "silver", "Silver"
        GOLD = "gold", "Gold"

    class WalletBucket(models.TextChoices):
        DEPOSIT = "deposit", "Deposit"
        WINNING = "winning", "Winning"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.SlugField(max_length=64, unique=True)
    title = models.CharField(max_length=120)
    description = models.TextField()
    category = models.CharField(max_length=24, choices=Category.choices)
    trigger = models.CharField(max_length=32, choices=Trigger.choices)
    target_value = models.PositiveIntegerField(default=1)
    xp_reward = models.PositiveIntegerField(default=0)
    wallet_reward = models.PositiveIntegerField(default=0)
    wallet_bucket = models.CharField(max_length=16, choices=WalletBucket.choices, default=WalletBucket.DEPOSIT)
    badge_tier = models.CharField(max_length=16, choices=BadgeTier.choices, default=BadgeTier.BRONZE)
    sort_order = models.PositiveIntegerField(default=100)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "title"]
        indexes = [
            models.Index(fields=["is_active", "sort_order"], name="ach_def_active_sort_idx"),
            models.Index(fields=["trigger", "target_value"], name="ach_def_trigger_target_idx"),
        ]

    def __str__(self) -> str:
        return self.code


class UserAchievement(models.Model):
    class Status(models.TextChoices):
        LOCKED = "locked", "Locked"
        UNLOCKED = "unlocked", "Unlocked"
        CLAIMED = "claimed", "Claimed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="achievements")
    definition = models.ForeignKey(AchievementDefinition, on_delete=models.CASCADE, related_name="user_achievements")
    progress_current = models.PositiveIntegerField(default=0)
    progress_target = models.PositiveIntegerField(default=1)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.LOCKED)
    unlocked_at = models.DateTimeField(blank=True, null=True)
    claimed_at = models.DateTimeField(blank=True, null=True)
    xp_awarded = models.PositiveIntegerField(default=0)
    wallet_awarded = models.PositiveIntegerField(default=0)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["definition__sort_order", "definition__title"]
        constraints = [
            models.UniqueConstraint(fields=["user", "definition"], name="unique_user_achievement"),
        ]
        indexes = [
            models.Index(fields=["user", "status"], name="user_achievement_status_idx"),
            models.Index(fields=["user", "-updated_at"], name="user_achievement_updated_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.definition_id}:{self.status}"


class XPEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="xp_events")
    amount = models.PositiveIntegerField()
    reason = models.CharField(max_length=120)
    idempotency_key = models.CharField(max_length=160, unique=True)
    source_model = models.CharField(max_length=80, blank=True, null=True)
    source_id = models.CharField(max_length=80, blank=True, null=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "-created_at"], name="xp_event_user_created_idx"),
            models.Index(fields=["reason", "-created_at"], name="xp_event_reason_created_idx"),
        ]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="xp_event_amount_positive"),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.amount}:{self.reason}"


class DailyActivity(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="daily_activities")
    activity_date = models.DateField()
    source = models.CharField(max_length=40, default="manual")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-activity_date"]
        constraints = [
            models.UniqueConstraint(fields=["user", "activity_date"], name="unique_daily_activity_per_user"),
        ]
        indexes = [
            models.Index(fields=["user", "-activity_date"], name="daily_activity_user_date_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.activity_date}"
