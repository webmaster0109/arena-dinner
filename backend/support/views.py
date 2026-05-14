from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse
import mimetypes
import re

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db.models import Q
from django.utils.text import slugify
from imagekitio import ImageKit
from config.rate_limits import hit_rate_limit, reject_response_for_rule
from rest_framework import permissions, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from accounts.security import get_client_ip

from .models import ContactSubmission, SupportTicket
from .serializers import (
    ContactSubmissionCreateSerializer,
    SupportTicketCreateSerializer,
    SupportTicketDetailSerializer,
    SupportTicketListSerializer,
    TicketManageSerializer,
    TicketMessageCreateSerializer,
    TicketReopenSerializer,
)
from .services import (
    on_ticket_created,
    on_ticket_updated,
    process_contact_submission_delivery,
    queue_contact_submission_delivery,
)

ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024
ALLOWED_ATTACHMENT_TYPES = {"image/jpeg", "image/png", "application/pdf"}


def can_manage_ticket(user: User, ticket: SupportTicket) -> bool:
    if user.role == User.Role.ADMIN:
        return True
    if ticket.assigned_agent_id and ticket.assigned_agent_id == user.id:
        return True
    return False


def can_view_ticket(user: User, ticket: SupportTicket) -> bool:
    return ticket.user_id == user.id or can_manage_ticket(user, ticket)


def guess_content_type(file_name: str, fallback: str) -> str:
    guessed, _ = mimetypes.guess_type(file_name)
    return guessed or fallback or "application/octet-stream"


def normalized_file_name(file_name: str, content_type: str) -> str:
    suffix = Path(file_name).suffix.lower()
    if not suffix:
        if content_type == "image/jpeg":
            suffix = ".jpg"
        elif content_type == "image/png":
            suffix = ".png"
        elif content_type == "application/pdf":
            suffix = ".pdf"
    stem = slugify(Path(file_name).stem) or "ticket-attachment"
    return f"{stem}{suffix}"


@lru_cache(maxsize=1)
def imagekit_client() -> ImageKit:
    private_key = settings.IMAGEKIT_PRIVATE_KEY
    if not private_key:
        raise ImproperlyConfigured("IMAGEKIT_PRIVATE_KEY is not configured.")
    return ImageKit(private_key=private_key)


def build_imagekit_url(file_path: str, fallback_url: str | None) -> str:
    endpoint = (settings.IMAGEKIT_URL_ENDPOINT or "").strip().rstrip("/")
    path = file_path if str(file_path).startswith("/") else f"/{file_path}"
    if endpoint and path:
        return imagekit_client().helper.build_url(url_endpoint=endpoint, src=path)
    if fallback_url:
        return fallback_url
    raise ImproperlyConfigured("IMAGEKIT_URL_ENDPOINT is required to build attachment URL.")


def validate_attachment_url(url: str):
    if not url:
        return
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise ValidationError({"attachments": "Attachment URL must be http/https."})
    host = parsed.netloc.lower()
    allowed_hosts = {"ik.imagekit.io", "imagekit.io"}
    if not any(token in host for token in allowed_hosts):
        raise ValidationError({"attachments": "Attachments must be uploaded through ImageKit."})


class SupportTicketListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        queryset = SupportTicket.objects.select_related("user", "assigned_agent")
        if request.user.role != User.Role.ADMIN:
            queryset = queryset.filter(user=request.user)

        status_filter = str(request.query_params.get("status", "")).strip().lower()
        category_filter = str(request.query_params.get("category", "")).strip().lower()
        search = str(request.query_params.get("search", "")).strip()
        player_filter = str(request.query_params.get("player", "")).strip()
        ordering = str(request.query_params.get("ordering", "")).strip()

        if status_filter and status_filter != "all":
            queryset = queryset.filter(status=status_filter)
        if category_filter and category_filter != "all":
            queryset = queryset.filter(category=category_filter)
        if player_filter and request.user.role == User.Role.ADMIN:
            queryset = queryset.filter(
                Q(user__username__icontains=player_filter)
                | Q(user__email__icontains=player_filter)
            )
        if search:
            queryset = queryset.filter(
                Q(ticket_number__icontains=search)
                | Q(subject__icontains=search)
                | Q(reference_key__icontains=search)
                | Q(user__username__icontains=search)
                | Q(user__email__icontains=search)
            )

        allowed_ordering = {
            "created_at",
            "-created_at",
            "updated_at",
            "-updated_at",
            "user__username",
            "-user__username",
        }
        if ordering not in allowed_ordering:
            ordering = "-updated_at"

        queryset = queryset.order_by(ordering)[:100]
        return Response({"results": SupportTicketListSerializer(queryset, many=True).data})

    def post(self, request):
        if request.user.role not in {User.Role.PLAYER, User.Role.CAPTAIN}:
            return Response(
                {"detail": "Only player accounts can raise support tickets from this endpoint."},
                status=status.HTTP_403_FORBIDDEN,
            )
        allowed, retry_after = hit_rate_limit("support_ticket_create", str(request.user.id))
        if not allowed:
            return reject_response_for_rule("support_ticket_create", retry_after)
        serializer = SupportTicketCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        ticket = serializer.save()
        on_ticket_created(ticket)
        return Response(SupportTicketDetailSerializer(ticket).data, status=status.HTTP_201_CREATED)


class ContactSubmissionCreateView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        source_ip = get_client_ip(request) or "unknown"
        allowed, retry_after = hit_rate_limit("contact_us_submit", source_ip)
        if not allowed:
            return reject_response_for_rule("contact_us_submit", retry_after)

        serializer = ContactSubmissionCreateSerializer(
            data=request.data,
            context={"request": request, "source_ip": source_ip},
        )
        serializer.is_valid(raise_exception=True)
        submission = serializer.save()

        delivered = process_contact_submission_delivery(submission)
        if not delivered:
            queue_contact_submission_delivery(submission)

        response_status = status.HTTP_201_CREATED if delivered else status.HTTP_202_ACCEPTED
        return Response(
            {
                "detail": (
                    "Thanks for contacting us. Your message has been delivered to our team."
                    if delivered
                    else "Thanks for contacting us. Your message is queued for delivery and being retried."
                ),
                "submission_id": str(submission.id),
                "delivery_status": ContactSubmission.DeliveryStatus.SENT if delivered else ContactSubmission.DeliveryStatus.PENDING,
            },
            status=response_status,
        )


class SupportTicketDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self, request, ticket_id) -> SupportTicket:
        ticket = (
            SupportTicket.objects.filter(id=ticket_id)
            .select_related("user", "assigned_agent")
            .prefetch_related(
                "attachments",
                "messages__sender",
                "messages__attachments",
                "status_events__changed_by",
            )
            .first()
        )
        if not ticket or not can_view_ticket(request.user, ticket):
            raise NotFound("Ticket not found.")
        return ticket

    def get(self, request, ticket_id):
        ticket = self.get_object(request, ticket_id)
        return Response(SupportTicketDetailSerializer(ticket).data)


class SupportTicketMessageCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, ticket_id):
        ticket = (
            SupportTicket.objects.filter(id=ticket_id)
            .select_related("user", "assigned_agent")
            .first()
        )
        if not ticket or not can_view_ticket(request.user, ticket):
            return Response({"detail": "Ticket not found."}, status=status.HTTP_404_NOT_FOUND)

        if request.user.id == ticket.user_id and ticket.status not in {
            SupportTicket.Status.OPEN,
            SupportTicket.Status.IN_REVIEW,
        }:
            return Response(
                {"detail": "Follow-up is only allowed on open or in-review tickets."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = TicketMessageCreateSerializer(
            data=request.data,
            context={"request": request, "ticket": ticket},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()

        ticket.refresh_from_db()
        actor_is_player = request.user.id == ticket.user_id
        on_ticket_updated(
            ticket,
            event="ticket_message_added",
            player_message=(
                "Support team replied on your ticket."
                if not actor_is_player
                else "You added a follow-up message."
            ),
            agent_message=(
                "Player responded on a support ticket."
                if actor_is_player
                else None
            ),
            notify_player=not actor_is_player,
            notify_admin_users=actor_is_player,
        )
        return Response(SupportTicketDetailSerializer(ticket).data, status=status.HTTP_201_CREATED)


class SupportTicketReopenView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, ticket_id):
        ticket = (
            SupportTicket.objects.filter(id=ticket_id)
            .select_related("user", "assigned_agent")
            .first()
        )
        if not ticket or ticket.user_id != request.user.id:
            return Response({"detail": "Ticket not found."}, status=status.HTTP_404_NOT_FOUND)

        if not ticket.is_reopen_allowed:
            return Response(
                {"detail": "This ticket can no longer be reopened."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = TicketReopenSerializer(
            data=request.data,
            context={"request": request, "ticket": ticket},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        ticket.refresh_from_db()
        on_ticket_updated(
            ticket,
            event="ticket_reopened",
            player_message="Your ticket has been reopened.",
            agent_message="Ticket reopened and requires review.",
            notify_player=True,
            notify_admin_users=True,
        )
        return Response(SupportTicketDetailSerializer(ticket).data)


class SupportTicketManageView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, ticket_id):
        if request.user.role != User.Role.ADMIN:
            return Response({"detail": "Admin access required."}, status=status.HTTP_403_FORBIDDEN)

        ticket = (
            SupportTicket.objects.filter(id=ticket_id)
            .select_related("user", "assigned_agent")
            .first()
        )
        if not ticket:
            return Response({"detail": "Ticket not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = TicketManageSerializer(
            data=request.data,
            context={"request": request, "ticket": ticket},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        ticket.refresh_from_db()
        on_ticket_updated(
            ticket,
            event="ticket_managed",
            player_message=f"Ticket status updated to {ticket.get_status_display()}.",
            agent_message=None,
            notify_player=True,
            notify_admin_users=False,
        )
        return Response(SupportTicketDetailSerializer(ticket).data)


class SupportAttachmentUploadView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        file_obj = request.FILES.get("file")
        if file_obj is None:
            return Response({"detail": "file is required."}, status=status.HTTP_400_BAD_REQUEST)

        size = int(getattr(file_obj, "size", 0) or 0)
        if size <= 0:
            return Response({"detail": "File is empty."}, status=status.HTTP_400_BAD_REQUEST)
        if size > ATTACHMENT_MAX_BYTES:
            return Response(
                {"detail": "File exceeds 5MB limit."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        incoming_type = str(getattr(file_obj, "content_type", "") or "")
        content_type = guess_content_type(file_obj.name, incoming_type).lower()
        if content_type == "image/jpg":
            content_type = "image/jpeg"
        if content_type not in ALLOWED_ATTACHMENT_TYPES:
            return Response(
                {"detail": "Only JPG, PNG and PDF files are supported."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        file_name = normalized_file_name(file_obj.name, content_type)
        file_bytes = file_obj.read()
        if not file_bytes:
            return Response({"detail": "File is empty."}, status=status.HTTP_400_BAD_REQUEST)

        base_folder = (settings.IMAGEKIT_UPLOAD_BASE_FOLDER or "/arenadinner").strip("/")
        upload_folder = f"/{base_folder}/support/tickets"

        try:
            result = imagekit_client().files.upload(
                file=file_bytes,
                file_name=file_name,
                folder=re.sub(r"/{2,}", "/", upload_folder),
                use_unique_file_name=True,
            )
            file_url = build_imagekit_url(result.file_path, result.url)
        except ImproperlyConfigured as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        except Exception as exc:  # noqa: BLE001
            return Response(
                {"detail": f"ImageKit upload failed: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        validate_attachment_url(file_url)
        return Response(
            {
                "file_url": file_url,
                "file_name": file_name,
                "content_type": content_type,
                "size_bytes": size,
                "file_id": result.file_id,
                "file_path": result.file_path,
            },
            status=status.HTTP_201_CREATED,
        )
