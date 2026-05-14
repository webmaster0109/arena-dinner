from django.urls import path

from .views import (
    ContactSubmissionCreateView,
    SupportAttachmentUploadView,
    SupportTicketDetailView,
    SupportTicketListCreateView,
    SupportTicketManageView,
    SupportTicketMessageCreateView,
    SupportTicketReopenView,
)

urlpatterns = [
    path("contact/", ContactSubmissionCreateView.as_view(), name="support-contact-create"),
    path("tickets/", SupportTicketListCreateView.as_view(), name="support-ticket-list-create"),
    path("tickets/<uuid:ticket_id>/", SupportTicketDetailView.as_view(), name="support-ticket-detail"),
    path("tickets/<uuid:ticket_id>/messages/", SupportTicketMessageCreateView.as_view(), name="support-ticket-message-create"),
    path("tickets/<uuid:ticket_id>/reopen/", SupportTicketReopenView.as_view(), name="support-ticket-reopen"),
    path("tickets/<uuid:ticket_id>/manage/", SupportTicketManageView.as_view(), name="support-ticket-manage"),
    path("attachments/upload/", SupportAttachmentUploadView.as_view(), name="support-attachment-upload"),
]
