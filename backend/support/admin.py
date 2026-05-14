from datetime import timedelta

from django.contrib import admin
from django.utils import timezone

from .models import ContactSubmission, SupportTicket, TicketAttachment, TicketMessage, TicketStatusEvent


class TicketAttachmentInline(admin.TabularInline):
    model = TicketAttachment
    extra = 0
    fields = ("file_name", "content_type", "size_bytes", "file_url", "uploaded_by", "created_at")
    readonly_fields = ("created_at",)


class TicketMessageInline(admin.TabularInline):
    model = TicketMessage
    extra = 0
    fields = ("sender", "sender_role", "message", "is_internal", "created_at")
    readonly_fields = ("created_at",)


class TicketStatusEventInline(admin.TabularInline):
    model = TicketStatusEvent
    extra = 0
    fields = ("from_status", "to_status", "changed_by", "note", "created_at")
    readonly_fields = ("created_at",)


@admin.register(SupportTicket)
class SupportTicketAdmin(admin.ModelAdmin):
    list_display = (
        "ticket_number",
        "user",
        "category",
        "priority",
        "status",
        "assigned_agent",
        "sla_due_at",
        "sla_indicator",
        "created_at",
    )
    list_filter = ("category", "priority", "status", "assigned_agent")
    search_fields = ("ticket_number", "subject", "reference_key", "user__username", "user__email")
    readonly_fields = ("ticket_number", "created_at", "updated_at", "is_sla_breached", "reopened_until")
    autocomplete_fields = ("user", "assigned_agent")
    inlines = [TicketMessageInline, TicketAttachmentInline, TicketStatusEventInline]
    actions = ("mark_in_review", "mark_resolved", "mark_closed")

    @admin.display(boolean=True, description="SLA Breached")
    def sla_indicator(self, obj: SupportTicket):
        return obj.is_sla_breached

    @admin.action(description="Set status to In Review")
    def mark_in_review(self, request, queryset):
        now = timezone.now()
        updated = queryset.exclude(status=SupportTicket.Status.CLOSED).update(
            status=SupportTicket.Status.IN_REVIEW,
            updated_at=now,
        )
        self.message_user(request, f"{updated} ticket(s) moved to In Review.")

    @admin.action(description="Set status to Resolved")
    def mark_resolved(self, request, queryset):
        now = timezone.now()
        updated = queryset.exclude(status=SupportTicket.Status.CLOSED).update(
            status=SupportTicket.Status.RESOLVED,
            resolved_at=now,
            reopened_until=now + timedelta(hours=48),
            updated_at=now,
        )
        self.message_user(request, f"{updated} ticket(s) moved to Resolved.")

    @admin.action(description="Set status to Closed")
    def mark_closed(self, request, queryset):
        now = timezone.now()
        updated = queryset.exclude(status=SupportTicket.Status.CLOSED).update(
            status=SupportTicket.Status.CLOSED,
            closed_at=now,
            updated_at=now,
        )
        self.message_user(request, f"{updated} ticket(s) moved to Closed.")


@admin.register(TicketMessage)
class TicketMessageAdmin(admin.ModelAdmin):
    list_display = ("ticket", "sender", "sender_role", "is_internal", "created_at")
    list_filter = ("sender_role", "is_internal")
    search_fields = ("ticket__ticket_number", "sender__username", "message")
    autocomplete_fields = ("ticket", "sender")


@admin.register(TicketAttachment)
class TicketAttachmentAdmin(admin.ModelAdmin):
    list_display = ("ticket", "file_name", "content_type", "size_bytes", "uploaded_by", "created_at")
    search_fields = ("ticket__ticket_number", "file_name", "file_url")
    autocomplete_fields = ("ticket", "message", "uploaded_by")


@admin.register(TicketStatusEvent)
class TicketStatusEventAdmin(admin.ModelAdmin):
    list_display = ("ticket", "from_status", "to_status", "changed_by", "created_at")
    list_filter = ("to_status",)
    search_fields = ("ticket__ticket_number", "note")
    autocomplete_fields = ("ticket", "changed_by")


@admin.register(ContactSubmission)
class ContactSubmissionAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "email",
        "subject",
        "delivery_status",
        "delivery_attempts",
        "sent_at",
        "created_at",
    )
    list_filter = ("delivery_status", "created_at")
    search_fields = ("name", "email", "subject", "message", "source_ip")
    readonly_fields = (
        "id",
        "created_at",
        "updated_at",
        "delivery_attempts",
        "sent_at",
        "last_attempt_at",
        "last_error",
    )
