from django.contrib import admin

from .models import CaptaincyRequest, PlatformSetting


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
        "gst_enabled",
        "gst_percentage",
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
