from django.contrib import admin

from .models import Referral, ReferralCode, SeasonPassClaim, SeasonPassTier


@admin.register(ReferralCode)
class ReferralCodeAdmin(admin.ModelAdmin):
    list_display = ("code", "user", "total_uses", "total_rewards_earned", "created_at")
    search_fields = ("code", "user__email", "user__username")
    ordering = ("-created_at",)


@admin.register(Referral)
class ReferralAdmin(admin.ModelAdmin):
    list_display = (
        "referrer",
        "referee",
        "status",
        "invalid_reason",
        "reward_amount",
        "referee_phone_normalized",
        "created_at",
        "confirmed_at",
        "rewarded_at",
    )
    list_filter = ("status", "created_at", "confirmed_at", "rewarded_at")
    search_fields = (
        "referrer__email",
        "referrer__username",
        "referee__email",
        "referee__username",
        "referee_phone_normalized",
        "referee_email_snapshot",
    )
    autocomplete_fields = ("referrer", "referee", "referral_code", "milestone_claim")
    ordering = ("-created_at",)


@admin.register(SeasonPassTier)
class SeasonPassTierAdmin(admin.ModelAdmin):
    list_display = ("tier_number", "title", "required_referrals", "reward_amount", "is_active", "created_at")
    list_filter = ("is_active",)
    search_fields = ("title",)
    ordering = ("tier_number",)


@admin.register(SeasonPassClaim)
class SeasonPassClaimAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "tier",
        "status",
        "reward_amount",
        "required_invites",
        "invites_count",
        "cycle_index",
        "claimed_at",
    )
    list_filter = ("status", "claimed_at", "tier")
    search_fields = ("user__email", "user__username", "tier__title")
    autocomplete_fields = ("user", "tier")
    ordering = ("-claimed_at",)
