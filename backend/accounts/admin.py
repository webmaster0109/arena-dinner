from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin

from .models import EmailOTP, LoginDevice, PasswordResetToken, User, WalletLedger


@admin.register(User)
class UserAdmin(DjangoUserAdmin):
    model = User
    list_display = ("email", "username", "role", "is_staff", "is_active")
    list_filter = ("role", "is_staff", "is_active")
    ordering = ("email",)
    search_fields = ("email", "username")
    fieldsets = (
        (None, {"fields": ("email", "password")}),
        (
            "Profile",
            {
                "fields": (
                    "username",
                    "role",
                    "display_name",
                    "avatar_url",
                    "bgmi_uid",
                    "ff_uid",
                    "wallet_balance",
                    "is_email_verified",
                    "email_verified_at",
                )
            },
        ),
        ("Permissions", {"fields": ("is_active", "is_staff", "is_superuser", "groups", "user_permissions")}),
        ("Important dates", {"fields": ("last_login",)}),
    )
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": (
                    "email",
                    "username",
                    "password1",
                    "password2",
                    "role",
                    "is_staff",
                    "is_active",
                    "is_email_verified",
                ),
            },
        ),
    )


@admin.register(EmailOTP)
class EmailOTPAdmin(admin.ModelAdmin):
    list_display = ("email", "purpose", "attempts", "expires_at", "consumed_at", "created_at")
    search_fields = ("email",)
    list_filter = ("purpose",)


@admin.register(PasswordResetToken)
class PasswordResetTokenAdmin(admin.ModelAdmin):
    list_display = ("user", "expires_at", "used_at", "created_at")
    search_fields = ("user__email", "user__username")


@admin.register(LoginDevice)
class LoginDeviceAdmin(admin.ModelAdmin):
    list_display = ("user", "device_id", "last_ip", "last_location", "last_seen_at")
    search_fields = ("user__email", "user__username", "device_id")


@admin.register(WalletLedger)
class WalletLedgerAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "direction",
        "bucket",
        "amount",
        "wallet_balance_before",
        "wallet_balance_after",
        "created_at",
    )
    search_fields = ("user__email", "user__username", "idempotency_key", "external_reference")
    list_filter = ("direction", "bucket")
