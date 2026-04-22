from django.contrib import admin

from .models import KYCAuditLog, KYCProfile


class KYCAuditLogInline(admin.TabularInline):
    model = KYCAuditLog
    extra = 0
    readonly_fields = ["from_status", "to_status", "note", "actor", "ip_address", "created_at"]
    can_delete = False
    ordering = ["-created_at"]


@admin.register(KYCProfile)
class KYCProfileAdmin(admin.ModelAdmin):
    list_display = ["user", "status", "pan_number", "aadhaar_number_last4", "updated_at"]
    list_filter = ["status"]
    search_fields = ["user__username", "user__email", "pan_number"]
    readonly_fields = ["id", "user", "created_at", "updated_at", "pan_cf_ref_id", "aadhaar_cf_ref_id"]
    inlines = [KYCAuditLogInline]
    actions = ["approve_kyc", "reject_kyc"]

    @admin.action(description="Approve selected KYC profiles")
    def approve_kyc(self, request, queryset):
        from django.utils import timezone
        updated = queryset.exclude(status=KYCProfile.Status.VERIFIED).update(
            status=KYCProfile.Status.VERIFIED,
            reviewed_by=request.user,
            reviewed_at=timezone.now(),
        )
        self.message_user(request, f"{updated} KYC profile(s) approved.")

    @admin.action(description="Reject selected KYC profiles")
    def reject_kyc(self, request, queryset):
        from django.utils import timezone
        updated = queryset.exclude(status=KYCProfile.Status.REJECTED).update(
            status=KYCProfile.Status.REJECTED,
            reviewed_by=request.user,
            reviewed_at=timezone.now(),
            rejection_reason="Rejected via admin bulk action.",
        )
        self.message_user(request, f"{updated} KYC profile(s) rejected.")
