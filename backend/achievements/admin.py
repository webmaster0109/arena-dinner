from django.contrib import admin

from .models import AchievementDefinition, DailyActivity, UserAchievement, XPEvent


@admin.register(AchievementDefinition)
class AchievementDefinitionAdmin(admin.ModelAdmin):
    list_display = ("code", "title", "category", "trigger", "target_value", "xp_reward", "wallet_reward", "is_active")
    list_filter = ("category", "trigger", "is_active", "badge_tier")
    search_fields = ("code", "title", "description")
    ordering = ("sort_order", "title")


@admin.register(UserAchievement)
class UserAchievementAdmin(admin.ModelAdmin):
    list_display = ("user", "definition", "status", "progress_current", "progress_target", "claimed_at")
    list_filter = ("status", "definition__category", "definition__badge_tier")
    search_fields = ("user__email", "user__username", "definition__code", "definition__title")
    autocomplete_fields = ("user", "definition")
    readonly_fields = ("created_at", "updated_at")


@admin.register(XPEvent)
class XPEventAdmin(admin.ModelAdmin):
    list_display = ("user", "amount", "reason", "created_at")
    search_fields = ("user__email", "user__username", "reason", "idempotency_key")
    readonly_fields = ("created_at",)


@admin.register(DailyActivity)
class DailyActivityAdmin(admin.ModelAdmin):
    list_display = ("user", "activity_date", "source", "created_at")
    list_filter = ("source", "activity_date")
    search_fields = ("user__email", "user__username")
    readonly_fields = ("created_at",)
