from django.contrib import admin

from .models import (
    AdminNotificationDelivery,
    AdminNotificationDispatch,
    CaptaincyRequest,
    DailyFinanceSummary,
    PlatformSetting,
    PaymentRiskReview,
    PromoCode,
    PromoRedemption,
    PromotionalEmailCampaign,
    PromotionalEmailDelivery,
)


@admin.register(PlatformSetting)
class PlatformSettingAdmin(admin.ModelAdmin):
    list_display = (
        "website_name",
        "website_logo",
        "favicon_icon",
        "support_email",
        "maintenance_mode",
        "registrations_enabled",
        "tournaments_visible",
        "facebook_auth_enabled",
        "discord_auth_enabled",
        "gst_enabled",
        "gst_percentage",
        "withdrawal_otp_verification_enabled",
        "updated_at",
    )

# Dashboard app has API-only views.


@admin.register(CaptaincyRequest)
class CaptaincyRequestAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "requested_team_name",
        "requested_team_tag",
        "status",
        "reviewed_by",
        "reviewed_at",
        "created_at",
    )
    list_filter = ("status", "created_at")
    search_fields = ("user__username", "user__email", "requested_team_name", "requested_team_tag")


@admin.register(DailyFinanceSummary)
class DailyFinanceSummaryAdmin(admin.ModelAdmin):
    list_display = (
        "date",
        "deposits",
        "entry_fees",
        "prize_payouts",
        "withdrawals",
        "refunds",
        "platform_revenue",
        "updated_at",
    )
    list_filter = ("date",)
    ordering = ("-date",)


@admin.register(PromotionalEmailCampaign)
class PromotionalEmailCampaignAdmin(admin.ModelAdmin):
    list_display = (
        "subject",
        "recipient_mode",
        "status",
        "total_recipients",
        "sent_count",
        "failed_count",
        "created_by",
        "sent_at",
        "created_at",
    )
    list_filter = ("recipient_mode", "status", "created_at")
    search_fields = ("subject", "created_by__username", "created_by__email")
    ordering = ("-created_at",)


@admin.register(PromotionalEmailDelivery)
class PromotionalEmailDeliveryAdmin(admin.ModelAdmin):
    list_display = (
        "campaign",
        "recipient_email",
        "status",
        "attempts",
        "sent_at",
        "created_at",
    )
    list_filter = ("status", "created_at")
    search_fields = ("recipient_email", "campaign__subject")
    ordering = ("-created_at",)


@admin.register(PromoCode)
class PromoCodeAdmin(admin.ModelAdmin):
    list_display = (
        "code",
        "title",
        "campaign_type",
        "discount_type",
        "discount_value",
        "bonus_amount",
        "is_active",
        "starts_at",
        "ends_at",
        "created_at",
    )
    list_filter = ("campaign_type", "discount_type", "is_active", "created_at")
    search_fields = ("code", "title")
    ordering = ("-created_at",)


@admin.register(PromoRedemption)
class PromoRedemptionAdmin(admin.ModelAdmin):
    list_display = (
        "code",
        "user",
        "campaign_type",
        "discount_amount",
        "bonus_amount",
        "transaction",
        "redeemed_at",
    )
    list_filter = ("campaign_type", "redeemed_at")
    search_fields = ("code", "user__username", "user__email", "transaction__external_reference")
    ordering = ("-redeemed_at",)


@admin.register(AdminNotificationDispatch)
class AdminNotificationDispatchAdmin(admin.ModelAdmin):
    list_display = (
        "notification_type",
        "title",
        "recipient_mode",
        "status",
        "total_recipients",
        "sent_count",
        "failed_count",
        "created_by",
        "sent_at",
        "created_at",
    )
    list_filter = ("notification_type", "recipient_mode", "status", "created_at")
    search_fields = ("title", "message")
    ordering = ("-created_at",)


@admin.register(AdminNotificationDelivery)
class AdminNotificationDeliveryAdmin(admin.ModelAdmin):
    list_display = (
        "dispatch",
        "recipient_user",
        "notification",
        "status",
        "created_at",
    )
    list_filter = ("status", "created_at")
    search_fields = ("recipient_user__username", "dispatch__title")
    ordering = ("-created_at",)


@admin.register(PaymentRiskReview)
class PaymentRiskReviewAdmin(admin.ModelAdmin):
    list_display = (
        "risk_type",
        "risk_level",
        "status",
        "score",
        "user",
        "transaction",
        "withdrawal",
        "reviewed_by",
        "reviewed_at",
        "created_at",
    )
    list_filter = ("risk_type", "risk_level", "status", "created_at")
    search_fields = ("user__username", "user__email", "review_note")
    ordering = ("-created_at",)
