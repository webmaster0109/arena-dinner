from django.contrib import admin

from .models import WebPushDelivery, WebPushSubscription


@admin.register(WebPushSubscription)
class WebPushSubscriptionAdmin(admin.ModelAdmin):
    list_display = ("user", "is_active", "failure_count", "last_success_at", "last_failure_at", "updated_at")
    list_filter = ("is_active", "last_success_at", "last_failure_at")
    search_fields = ("user__email", "user__username", "endpoint", "device_id")
    readonly_fields = ("created_at", "updated_at", "last_success_at", "last_failure_at")


@admin.register(WebPushDelivery)
class WebPushDeliveryAdmin(admin.ModelAdmin):
    list_display = ("notification", "subscription", "status", "attempts", "response_status", "created_at")
    list_filter = ("status", "response_status")
    search_fields = ("notification__title", "notification__user__email", "subscription__endpoint")
    readonly_fields = ("created_at", "updated_at", "sent_at", "failed_at")
