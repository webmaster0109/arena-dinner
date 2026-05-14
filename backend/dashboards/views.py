import logging
import csv
import re
from io import StringIO
from datetime import timedelta
from decimal import Decimal
from urllib.parse import urlparse, urlunparse
from django.contrib.postgres.search import SearchQuery, SearchRank, TrigramSimilarity
from django.db import IntegrityError, transaction as db_transaction
from django.db.models import Count, Exists, ExpressionWrapper, F, FloatField, OuterRef, Q, Subquery, Sum
from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from accounts.wallets import WalletError, credit_wallet, debit_wallet
from config.email_events import (
    render_promotional_email_html,
    send_promotional_email,
    send_entry_fee_paid_email,
    send_low_balance_alert_email,
    send_payout_failed_email,
    send_payout_initiated_email,
    send_payout_success_email,
    send_refund_initiated_email,
    send_tournament_registration_confirmed_email,
)
from config.observability import get_observability_snapshot, incr_counter, observe_event
from config.rate_limits import hit_rate_limit, reject_response_for_rule
from payments.invoicing import (
    calculate_payment_pricing,
    generate_and_send_invoice_for_transaction,
    render_payment_invoice_pdf,
    render_payout_receipt_pdf,
    render_wallet_statement_pdf,
)
from payments.services import (
    CashfreePayoutError,
    CashfreeServiceError,
    get_cashfree_phone_otp_service,
    get_cashfree_payout_service,
    get_cashfree_service,
)
from push_notifications.services import queue_web_push_for_notifications
from tournaments.models import (
    MatchResult,
    Notification,
    PaymentInvoice,
    Registration,
    Team,
    TeamJoinInvitation,
    TeamJoinRequest,
    TeamMember,
    Tenant,
    Tournament,
    Transaction,
    WithdrawalAuditLog,
    WithdrawalRequest,
)
from tournaments.match_plan import (
    MatchPlanError,
    build_tournament_match_plan_rows,
    get_map_rotation_for_game,
    get_required_match_count_for_game,
    sync_tournament_match_plan,
)
from tournaments.notification_cache import invalidate_unread_cache
from tournaments.serializers import TournamentSerializer, WithdrawalRequestSerializer
from .models import (
    AdminNotificationDelivery,
    AdminNotificationDispatch,
    CaptaincyRequest,
    PaymentRiskReview,
    PlatformSetting,
    PromoCode,
    PromoRedemption,
    PromotionalEmailCampaign,
    PromotionalEmailDelivery,
)
from .risk_engine import evaluate_prize_payout_risk, evaluate_withdrawal_risk
from .promotions import (
    build_promo_application_for_campaigns,
    finalize_promo_redemption,
    promo_application_from_metadata,
)
from .read_models import (
    get_admin_finance_snapshot_response,
    get_organizer_dashboard_snapshot_response,
    get_player_dashboard_snapshot_response,
)
from .reputation import build_player_reputation_payload

TEAM_MIN_MEMBERS = 2
TEAM_MAX_MEMBERS = 5
TOURNAMENT_REQUIRED_PARTICIPANTS = {
    Tournament.TeamSize.SOLO: 1,
    Tournament.TeamSize.DUO: 2,
    Tournament.TeamSize.SQUAD: 4,
}
WITHDRAW_MIN_AMOUNT = 30000
WITHDRAW_MAX_AMOUNT = 1_000_000
WITHDRAW_MAX_DAILY_AMOUNT = 1_000_000
WITHDRAW_MAX_DAILY_ATTEMPTS = 3
TEAM_PREFETCH_FIELDS = [
    "members__user",
    "invitations__invited_user",
    "invitations__invited_by",
    "invitations__team",
    "join_requests__player",
    "join_requests__reviewed_by",
    "join_requests__team",
]
logger = logging.getLogger(__name__)
UPI_REGEX = re.compile(r"^[A-Za-z0-9.\-_]{2,}@[A-Za-z]{2,}$")
IFSC_REGEX = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")


def _normalize_indian_phone(value: str | None) -> str:
    raw = str(value or "").strip()
    if not raw:
        return ""
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits


def _is_phone_otp_supported() -> bool:
    return bool(settings.CASHFREE_PHONE_OTP_ENABLED and get_cashfree_phone_otp_service().is_configured)


def _payment_phone_gate_payload(user: User) -> dict | None:
    """
    Returns an error payload when payment must be blocked because phone
    is missing or not verified for the user's current profile number.
    """
    # Keep this rule focused on player-facing payment flows.
    if user.role not in {User.Role.PLAYER, User.Role.CAPTAIN}:
        return None

    from kyc.models import PhoneVerification

    phone = _normalize_indian_phone(user.phone_number)
    if len(phone) != 10:
        return {
            "detail": "Add your phone number in profile and verify it before making a payment.",
            "code": "phone_number_missing",
            "phone_verification_required": True,
            "has_phone_number": False,
        }

    verified_for_profile = PhoneVerification.objects.filter(
        user=user,
        status=PhoneVerification.Status.VERIFIED,
        phone_number=phone,
    ).exists()
    if not verified_for_profile:
        return {
            "detail": "Phone verification is required before making a payment. Please verify your current profile phone number.",
            "code": "phone_verification_required",
            "phone_verification_required": True,
            "has_phone_number": True,
            "phone_number": f"+91-XXXXXX{phone[-4:]}",
        }

    return None


def tournament_schedule_label(tournament: Tournament) -> str:
    if not tournament.start_date:
        return "To be announced"
    return timezone.localtime(tournament.start_date).strftime("%d %b %Y, %I:%M %p")


def _tx_metadata(
    existing: dict | None = None,
    extra: dict | None = None,
) -> dict:
    data = dict(existing or {})
    if extra:
        data.update(extra)
    return data


def _promo_payload(application) -> dict | None:
    if application is None or application.promo is None:
        return None
    return {
        "id": str(application.promo.id),
        "code": application.code,
        "title": application.promo.title,
        "campaign_type": application.campaign_type,
        "discount_amount": application.discount_amount,
        "bonus_amount": application.bonus_amount,
        "original_amount": application.original_amount,
        "final_amount": application.final_amount,
        "message": application.message,
    }


def _ensure_https_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if not url:
        return url

    parsed = urlparse(url)
    if not parsed.scheme or not parsed.netloc:
        return url
    if parsed.scheme.lower() == "https":
        return url

    host = (parsed.hostname or "").lower()
    should_force_https = (
        str(getattr(settings, "CASHFREE_ENV", "")).upper() == "PRODUCTION"
        or host in {"localhost", "127.0.0.1", "::1"}
    )
    if not should_force_https:
        return url

    return urlunparse(parsed._replace(scheme="https"))


def _cashfree_url_bundle(return_path: str) -> tuple[str, str]:
    backend_base = _ensure_https_url(getattr(settings, "BACKEND_BASE_URL", ""))
    app_base = _ensure_https_url(getattr(settings, "APP_BASE_URL", ""))
    notify_url = f"{backend_base}/api/payments/cashfree/webhook/"
    return_url = f"{app_base}{return_path}"
    return notify_url, return_url


def _ist_day_window(now=None):
    local_now = timezone.localtime(now or timezone.now())
    day_start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    day_end = day_start + timedelta(days=1)
    return day_start, day_end


def _withdrawal_usage_snapshot(user: User, *, for_update: bool = False):
    day_start, day_end = _ist_day_window()
    queryset = WithdrawalRequest.objects.filter(
        user=user,
        requested_at__gte=day_start,
        requested_at__lt=day_end,
    )
    if for_update:
        queryset = queryset.select_for_update()
    requests = list(queryset)
    attempts_used = len(requests)
    used_amount = sum(
        int(item.amount or 0)
        for item in requests
        if item.status in {WithdrawalRequest.Status.PENDING, WithdrawalRequest.Status.APPROVED}
    )
    pending_exists = any(item.status == WithdrawalRequest.Status.PENDING for item in requests)
    remaining_amount = max(0, WITHDRAW_MAX_DAILY_AMOUNT - used_amount)
    remaining_attempts = max(0, WITHDRAW_MAX_DAILY_ATTEMPTS - attempts_used)
    return {
        "used_amount": used_amount,
        "remaining_amount": remaining_amount,
        "attempts_used": attempts_used,
        "remaining_attempts": remaining_attempts,
        "pending_exists": pending_exists,
    }


def _withdrawal_limits_payload(snapshot: dict):
    return {
        "min_per_request": WITHDRAW_MIN_AMOUNT,
        "max_per_request": WITHDRAW_MAX_AMOUNT,
        "max_daily_amount": WITHDRAW_MAX_DAILY_AMOUNT,
        "max_daily_attempts": WITHDRAW_MAX_DAILY_ATTEMPTS,
        "used_today": int(snapshot["used_amount"]),
        "remaining_today": int(snapshot["remaining_amount"]),
        "attempts_used_today": int(snapshot["attempts_used"]),
        "remaining_attempts_today": int(snapshot["remaining_attempts"]),
        "has_pending_request": bool(snapshot["pending_exists"]),
    }


def _mask_account_number(value: str) -> str:
    value = str(value or "").strip()
    if not value:
        return ""
    if len(value) <= 4:
        return value
    return ("*" * (len(value) - 4)) + value[-4:]


def _mask_upi_id(value: str) -> str:
    value = str(value or "").strip()
    if "@" not in value:
        return value
    local, domain = value.split("@", 1)
    if len(local) <= 2:
        masked_local = local[0] + "*" if len(local) == 2 else "*"
    else:
        masked_local = local[:2] + ("*" * (len(local) - 2))
    return f"{masked_local}@{domain}"


class IsAdminRole(permissions.BasePermission):
    def has_permission(self, request, _view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role == "admin"
        )


class IsOrganizerOrAdminRole(permissions.BasePermission):
    def has_permission(self, request, _view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role in {"organizer", "admin"}
        )


class IsPlayerOrCaptainRole(permissions.BasePermission):
    def has_permission(self, request, _view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role in {"player", "captain"}
        )


def _base_promotional_player_queryset():
    return User.objects.exclude(email__isnull=True).exclude(email__exact="").filter(
        role__in={User.Role.PLAYER, User.Role.CAPTAIN}
    )


def _build_promotional_recipient_queryset(*, mode: str, selected_user_id=None, filters: dict | None = None):
    filters = dict(filters or {})
    queryset = _base_promotional_player_queryset()

    active_only = bool(filters.get("active_only", True))
    if active_only:
        queryset = queryset.filter(is_active=True)

    if mode == PromotionalEmailCampaign.RecipientMode.SELECTED_PLAYER:
        return queryset.filter(id=selected_user_id)

    if mode == PromotionalEmailCampaign.RecipientMode.FILTERED_PLAYERS:
        role_filter = str(filters.get("role") or "all").strip().lower()
        if role_filter in {User.Role.PLAYER, User.Role.CAPTAIN}:
            queryset = queryset.filter(role=role_filter)

        if "email_verified" in filters:
            queryset = queryset.filter(is_email_verified=bool(filters["email_verified"]))

        if "phone_verified" in filters:
            from kyc.models import PhoneVerification

            if bool(filters["phone_verified"]):
                queryset = queryset.filter(phone_verifications__status=PhoneVerification.Status.VERIFIED).distinct()
            else:
                queryset = queryset.exclude(phone_verifications__status=PhoneVerification.Status.VERIFIED)

        if "kyc_verified" in filters:
            from kyc.models import KYCProfile

            if bool(filters["kyc_verified"]):
                queryset = queryset.filter(kyc_profile__status=KYCProfile.Status.VERIFIED)
            else:
                queryset = queryset.exclude(kyc_profile__status=KYCProfile.Status.VERIFIED)

    return queryset


ADMIN_NOTIFICATION_KIND_MAP = {
    AdminNotificationDispatch.NotificationType.TOURNAMENT_UPDATE: Notification.Kind.TOURNAMENT,
    AdminNotificationDispatch.NotificationType.PAYMENT_UPDATE: Notification.Kind.SUCCESS,
    AdminNotificationDispatch.NotificationType.WITHDRAWAL_UPDATE: Notification.Kind.WARNING,
    AdminNotificationDispatch.NotificationType.REFERRAL_REWARD: Notification.Kind.PRIZE,
    AdminNotificationDispatch.NotificationType.GENERAL_ANNOUNCEMENT: Notification.Kind.INFO,
    AdminNotificationDispatch.NotificationType.PROMOTIONAL_OFFER: Notification.Kind.SUCCESS,
    AdminNotificationDispatch.NotificationType.ACCOUNT_ALERT: Notification.Kind.WARNING,
}

ADMIN_NOTIFICATION_CATEGORY_MAP = {
    AdminNotificationDispatch.NotificationType.TOURNAMENT_UPDATE: Notification.Category.MATCH_UPDATE,
    AdminNotificationDispatch.NotificationType.PAYMENT_UPDATE: Notification.Category.PAYMENT_STATUS,
    AdminNotificationDispatch.NotificationType.WITHDRAWAL_UPDATE: Notification.Category.WITHDRAWAL_STATUS,
    AdminNotificationDispatch.NotificationType.REFERRAL_REWARD: Notification.Category.REWARD,
    AdminNotificationDispatch.NotificationType.GENERAL_ANNOUNCEMENT: Notification.Category.GENERAL,
    AdminNotificationDispatch.NotificationType.PROMOTIONAL_OFFER: Notification.Category.GENERAL,
    AdminNotificationDispatch.NotificationType.ACCOUNT_ALERT: Notification.Category.ACCOUNT,
}


def _build_admin_notification_recipient_queryset(*, mode: str, selected_user_id=None, tournament_id=None, filters: dict | None = None):
    filters = dict(filters or {})
    queryset = _base_promotional_player_queryset()

    active_only = bool(filters.get("active_only", True))
    if active_only:
        queryset = queryset.filter(is_active=True)

    if mode == AdminNotificationDispatch.RecipientMode.SELECTED_PLAYER:
        return queryset.filter(id=selected_user_id)

    if mode == AdminNotificationDispatch.RecipientMode.TOURNAMENT_PARTICIPANTS:
        registrations = Registration.objects.filter(tournament_id=tournament_id).exclude(
            approval_status=Registration.ApprovalStatus.REJECTED
        )
        team_ids = list(registrations.values_list("team_id", flat=True))
        if not team_ids:
            return queryset.none()
        return queryset.filter(
            Q(captained_teams__id__in=team_ids) | Q(team_memberships__team_id__in=team_ids)
        ).distinct()

    if mode == AdminNotificationDispatch.RecipientMode.FILTERED_PLAYERS:
        role_filter = str(filters.get("role") or "all").strip().lower()
        if role_filter in {User.Role.PLAYER, User.Role.CAPTAIN}:
            queryset = queryset.filter(role=role_filter)
        if "email_verified" in filters:
            queryset = queryset.filter(is_email_verified=bool(filters["email_verified"]))
        if "phone_verified" in filters:
            from kyc.models import PhoneVerification

            if bool(filters["phone_verified"]):
                queryset = queryset.filter(phone_verifications__status=PhoneVerification.Status.VERIFIED).distinct()
            else:
                queryset = queryset.exclude(phone_verifications__status=PhoneVerification.Status.VERIFIED)
        if "kyc_verified" in filters:
            from kyc.models import KYCProfile

            if bool(filters["kyc_verified"]):
                queryset = queryset.filter(kyc_profile__status=KYCProfile.Status.VERIFIED)
            else:
                queryset = queryset.exclude(kyc_profile__status=KYCProfile.Status.VERIFIED)

    return queryset


def get_user_team_ids(user):
    member_team_ids = TeamMember.objects.filter(user=user).values_list("team_id", flat=True)
    captain_team_ids = Team.objects.filter(captain=user).values_list("id", flat=True)
    return list(set(list(member_team_ids) + list(captain_team_ids)))


def serialize_team_invitation(invitation: TeamJoinInvitation):
    return {
        "id": str(invitation.id),
        "team_id": str(invitation.team_id),
        "team_name": invitation.team.name,
        "team_tag": invitation.team.tag,
        "team_logo_url": invitation.team.logo_url,
        "invited_user_id": str(invitation.invited_user_id),
        "invited_user_username": invitation.invited_user.username,
        "invited_user_email": invitation.invited_user.email,
        "invited_user_avatar_url": invitation.invited_user.avatar_url,
        "invited_by_id": str(invitation.invited_by_id),
        "invited_by_username": invitation.invited_by.username,
        "in_game_name": invitation.in_game_name,
        "message": invitation.message,
        "status": invitation.status,
        "responded_at": invitation.responded_at,
        "created_at": invitation.created_at,
        "updated_at": invitation.updated_at,
    }


def serialize_team_join_request(join_request: TeamJoinRequest):
    player = join_request.player
    return {
        "id": str(join_request.id),
        "team_id": str(join_request.team_id),
        "team_name": join_request.team.name,
        "team_tag": join_request.team.tag,
        "team_logo_url": join_request.team.logo_url,
        "player_id": str(join_request.player_id),
        "player_username": player.username,
        "player_email": player.email,
        "player_avatar_url": player.avatar_url,
        "player_display_name": player.display_name,
        "player_bgmi_uid": player.bgmi_uid,
        "player_ff_uid": player.ff_uid,
        "player_created_at": player.created_at,
        "in_game_name": join_request.in_game_name,
        "message": join_request.message,
        "status": join_request.status,
        "reviewed_by_id": str(join_request.reviewed_by_id) if join_request.reviewed_by_id else None,
        "reviewed_by_username": join_request.reviewed_by.username if join_request.reviewed_by_id else None,
        "review_note": join_request.review_note,
        "responded_at": join_request.responded_at,
        "created_at": join_request.created_at,
        "updated_at": join_request.updated_at,
    }


def serialize_player_team(team, user):
    members = [
        {
            "id": str(member.user_id),
            "username": member.user.username,
            "avatar_url": member.user.avatar_url,
            "in_game_name": member.in_game_name,
            "is_captain": member.user_id == team.captain_id,
        }
        for member in team.members.all()
    ]
    member_count = len(members)
    pending_invitations = []
    incoming_join_requests = []
    if team.captain_id == user.id:
        pending_invitations = [
            serialize_team_invitation(invitation)
            for invitation in team.invitations.all()
            if invitation.status == TeamJoinInvitation.Status.PENDING
        ]
        incoming_join_requests = [
            serialize_team_join_request(join_request)
            for join_request in team.join_requests.all()
            if join_request.status == TeamJoinRequest.Status.PENDING
        ]

    return {
        "id": str(team.id),
        "name": team.name,
        "tag": team.tag,
        "logo_url": team.logo_url,
        "is_captain": team.captain_id == user.id,
        "captain": {
            "id": str(team.captain_id),
            "username": team.captain.username,
            "avatar_url": team.captain.avatar_url,
        },
        "tournament": (
            {
                "id": str(team.tournament_id),
                "title": team.tournament.title,
                "status": team.tournament.status,
                "game": team.tournament.game,
                "start_date": team.tournament.start_date,
            }
            if team.tournament is not None
            else None
        ),
        "members": members,
        "member_count": member_count,
        "min_members_required": TEAM_MIN_MEMBERS,
        "max_members_allowed": TEAM_MAX_MEMBERS,
        "is_ready_for_registration": member_count >= TEAM_MIN_MEMBERS,
        "pending_invitations": pending_invitations,
        "incoming_join_requests": incoming_join_requests,
    }


def serialize_captaincy_request(request_obj: CaptaincyRequest):
    return {
        "id": str(request_obj.id),
        "requested_team_name": request_obj.requested_team_name,
        "requested_team_tag": request_obj.requested_team_tag,
        "status": request_obj.status,
        "reviewed_by": str(request_obj.reviewed_by_id) if request_obj.reviewed_by_id else None,
        "reviewed_at": request_obj.reviewed_at,
        "created_at": request_obj.created_at,
        "updated_at": request_obj.updated_at,
    }


def _required_participants_for_tournament(tournament: Tournament) -> int:
    return TOURNAMENT_REQUIRED_PARTICIPANTS.get(tournament.team_size, 4)


def _active_team_member_count(team: Team) -> int:
    return TeamMember.objects.filter(team=team).values("user_id").distinct().count()


def _get_captain_team_for_registration(user: User, tournament: Tournament | None = None):
    teams = list(
        Team.objects.filter(captain=user)
        .select_related("captain", "tournament")
        .prefetch_related(*TEAM_PREFETCH_FIELDS)
        .order_by("-created_at")
    )
    if tournament is None:
        return teams[0] if teams else None

    if tournament.team_size == Tournament.TeamSize.SOLO:
        return None

    required_participants = _required_participants_for_tournament(tournament)
    exact_match_teams = [
        team
        for team in teams
        if _active_team_member_count(team) == required_participants
    ]
    if not exact_match_teams:
        return teams[0] if teams else None

    tournament_exact_match = next(
        (team for team in exact_match_teams if team.tournament_id == tournament.id),
        None,
    )
    if tournament_exact_match is not None:
        return tournament_exact_match
    return exact_match_teams[0]


def _get_or_create_solo_registration_team(*, user: User, tournament: Tournament) -> Team:
    existing_registration = (
        Registration.objects.filter(tournament=tournament, team__captain=user)
        .select_related("team")
        .first()
    )
    if existing_registration is not None:
        return existing_registration.team

    team_name = f"{user.username} Solo {str(tournament.id)[:8]}"
    team = Team.objects.create(
        name=team_name,
        captain=user,
        tournament=tournament,
    )
    TeamMember.objects.get_or_create(
        team=team,
        user=user,
        defaults={
            "in_game_name": user.display_name or user.username,
        },
    )
    return team


def _validate_registration_preconditions(*, user: User, tournament: Tournament, captain_team: Team | None):
    if tournament.status != Tournament.Status.OPEN:
        raise serializers.ValidationError("Tournament registration is closed.")

    required_participants = _required_participants_for_tournament(tournament)
    if tournament.team_size == Tournament.TeamSize.SOLO:
        if Registration.objects.filter(tournament=tournament, team__captain=user).exists():
            raise serializers.ValidationError("You are already registered in this tournament.")
    else:
        if captain_team is None:
            if tournament.team_size == Tournament.TeamSize.DUO:
                raise serializers.ValidationError(
                    "A full 2-player team is required to join Duo tournaments."
                )
            raise serializers.ValidationError(
                "A full 4-player team is required to join Squad tournaments."
            )

        member_count = _active_team_member_count(captain_team)
        if member_count != required_participants:
            raise serializers.ValidationError(
                f"This {tournament.get_team_size_display()} tournament requires exactly "
                f"{required_participants} confirmed players in your team."
            )

        if Registration.objects.filter(tournament=tournament, team=captain_team).exists():
            raise serializers.ValidationError("Your team is already registered in this tournament.")

    if int(tournament.filled_slots or 0) >= int(tournament.total_slots or 0):
        raise serializers.ValidationError("Tournament slots are full.")


def _wallet_debit(user: User, *, amount: int, bucket: str = "deposit"):
    try:
        delta = debit_wallet(user, amount=amount, bucket=bucket)
    except WalletError as exc:
        raise serializers.ValidationError(str(exc)) from exc
    return delta.total_before, delta.total_after


def _wallet_credit(user: User, *, amount: int, bucket: str = "deposit"):
    try:
        delta = credit_wallet(user, amount=amount, bucket=bucket)
    except WalletError as exc:
        raise serializers.ValidationError(str(exc)) from exc
    return delta.total_before, delta.total_after


class PlayerDashboardView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        payload = get_player_dashboard_snapshot_response(request.user.id)
        return Response(payload)


class PlayerReputationView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def get(self, request):
        return Response(build_player_reputation_payload(request.user))


class PlayerTournamentsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        team_ids = get_user_team_ids(user)

        registrations = (
            Registration.objects.filter(team_id__in=team_ids)
            .select_related("team", "tournament")
            .order_by("-registered_at")
        )

        registered = [
            {
                "registration_id": str(registration.id),
                "registered_at": registration.registered_at,
                "payment_status": registration.payment_status,
                "approval_status": registration.approval_status,
                "slot_number": registration.slot_number,
                "team": {
                    "id": str(registration.team_id),
                    "name": registration.team.name,
                    "tag": registration.team.tag,
                    "logo_url": registration.team.logo_url,
                },
                "tournament": TournamentSerializer(registration.tournament).data,
            }
            for registration in registrations
        ]

        registered_tournament_ids = list(
            registrations.values_list("tournament_id", flat=True).distinct()
        )
        discover = Tournament.objects.filter(
            status__in=[Tournament.Status.OPEN, Tournament.Status.ONGOING]
        ).exclude(id__in=registered_tournament_ids)[:8]

        return Response(
            {
                "registered": registered,
                "discover": TournamentSerializer(discover, many=True).data,
            }
        )


class PlayerTournamentRegistrationView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, tournament_id):
        user = request.user
        tournament = Tournament.objects.filter(id=tournament_id).first()
        if tournament is None:
            return Response({"detail": "Tournament not found."}, status=status.HTTP_404_NOT_FOUND)
        captain_team = _get_captain_team_for_registration(user, tournament)
        try:
            _validate_registration_preconditions(user=user, tournament=tournament, captain_team=captain_team)
        except serializers.ValidationError as exc:
            return Response({"detail": str(exc.detail)}, status=status.HTTP_400_BAD_REQUEST)

        approval_status = (
            Registration.ApprovalStatus.APPROVED
            if tournament.approval_mode == Tournament.ApprovalMode.AUTO
            else Registration.ApprovalStatus.PENDING
        )
        payment_method = str(request.data.get("payment_method", "")).strip().lower()
        payment_status = Registration.PaymentStatus.PAID
        payment_tx: Transaction | None = None
        payment_reference: str | None = None
        organizer_wallet_before: int | None = None
        organizer_wallet_after: int | None = None
        promo_application = None
        promo_code = request.data.get("promo_code")
        try:
            promo_application = build_promo_application_for_campaigns(
                user=user,
                code=promo_code,
                campaign_types={PromoCode.CampaignType.ENTRY_FEE, PromoCode.CampaignType.SEASONAL},
                original_amount=int(tournament.entry_fee or 0),
                amount_unit="paise",
            )
        except serializers.ValidationError as exc:
            return Response({"detail": str(exc.detail)}, status=status.HTTP_400_BAD_REQUEST)
        discounted_entry_fee = promo_application.final_amount if promo_application.promo else int(tournament.entry_fee or 0)
        pricing = calculate_payment_pricing(discounted_entry_fee)

        if tournament.entry_fee <= 0:
            payment_method = "free"
        elif discounted_entry_fee <= 0:
            payment_method = "promo"
        elif payment_method not in {"wallet", "cashfree"}:
            return Response(
                {"detail": "payment_method must be 'wallet' or 'cashfree' for paid tournaments."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        else:
            payment_gate_error = _payment_phone_gate_payload(user)
            if payment_gate_error:
                return Response(payment_gate_error, status=status.HTTP_412_PRECONDITION_FAILED)

        try:
            with db_transaction.atomic():
                payer = User.objects.select_for_update().get(id=user.id)
                organizer = User.objects.select_for_update().get(id=tournament.organizer_id)
                # Lock the tournament row so concurrent registrations serialize here.
                locked_tournament = Tournament.objects.select_for_update().get(id=tournament.id)
                current_filled_slots = Registration.objects.select_for_update().filter(
                    tournament=locked_tournament,
                ).exclude(
                    approval_status=Registration.ApprovalStatus.REJECTED,
                ).count()
                if current_filled_slots >= int(locked_tournament.total_slots or 0):
                    return Response({"detail": "Tournament slots are full."}, status=status.HTTP_400_BAD_REQUEST)

                if locked_tournament.entry_fee > 0 and payment_method == "wallet":
                    try:
                        wallet_before, wallet_after = _wallet_debit(payer, amount=pricing.total_amount)
                    except serializers.ValidationError as exc:
                        return Response({"detail": str(exc.detail)}, status=status.HTTP_400_BAD_REQUEST)

                    payment_tx = Transaction.objects.create(
                        user=payer,
                        tournament=tournament,
                        type=Transaction.Type.ENTRY_FEE,
                        status=Transaction.Status.SUCCESS,
                        amount=pricing.total_amount,
                        description=f"Entry fee paid from wallet for {tournament.title}",
                        external_reference=f"WALLET-{timezone.now().strftime('%y%m%d%H%M%S')}",
                        metadata={
                            "payment_method": "wallet",
                            "wallet_before": wallet_before,
                            "wallet_after": wallet_after,
                            "original_entry_fee": int(locked_tournament.entry_fee or 0),
                            **promo_application.metadata(amount_unit="paise"),
                            "base_amount": pricing.base_amount,
                            "fee_percent": str(pricing.fee_percent),
                            "fee_amount": pricing.fee_amount,
                            "total_amount": pricing.total_amount,
                            "currency": "INR",
                        },
                    )
                    payment_reference = payment_tx.external_reference

                if locked_tournament.entry_fee > 0 and payment_method == "promo":
                    payment_tx = Transaction.objects.create(
                        user=payer,
                        tournament=tournament,
                        type=Transaction.Type.ENTRY_FEE,
                        status=Transaction.Status.SUCCESS,
                        amount=0,
                        description=f"Entry fee waived by promo for {tournament.title}",
                        external_reference=f"PROMO-{promo_application.code}",
                        metadata={
                            "payment_method": "promo",
                            "original_entry_fee": int(locked_tournament.entry_fee or 0),
                            **promo_application.metadata(amount_unit="paise"),
                            "base_amount": 0,
                            "fee_percent": str(pricing.fee_percent),
                            "fee_amount": 0,
                            "total_amount": 0,
                            "currency": "INR",
                        },
                    )
                    payment_reference = payment_tx.external_reference

                if tournament.entry_fee > 0 and payment_method == "cashfree":
                    tx_id = str(request.data.get("payment_transaction_id") or "").strip()
                    order_id = str(request.data.get("cashfree_order_id") or "").strip()
                    if not tx_id:
                        return Response(
                            {"detail": "payment_transaction_id is required for Cashfree payment."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )

                    payment_tx = (
                        Transaction.objects.select_for_update()
                        .filter(
                            id=tx_id,
                            user=payer,
                            tournament=tournament,
                            type=Transaction.Type.ENTRY_FEE,
                        )
                        .first()
                    )
                    if payment_tx is None:
                        return Response({"detail": "Payment transaction not found."}, status=status.HTTP_404_NOT_FOUND)
                    if payment_tx.status == Transaction.Status.FAILED:
                        return Response({"detail": "Payment transaction already failed."}, status=status.HTTP_400_BAD_REQUEST)

                    metadata = dict(payment_tx.metadata or {})
                    if metadata.get("promo_code"):
                        promo_application = promo_application_from_metadata(metadata)
                    pricing = calculate_payment_pricing(int(metadata.get("base_amount") or pricing.base_amount))
                    expected_order_id = str(metadata.get("cashfree_order_id") or payment_tx.external_reference or "").strip()
                    payment_id = str(metadata.get("cf_payment_id") or "")

                    if payment_tx.status != Transaction.Status.SUCCESS:
                        if not order_id:
                            order_id = expected_order_id
                        if not order_id:
                            return Response(
                                {"detail": "cashfree_order_id is required."},
                                status=status.HTTP_400_BAD_REQUEST,
                            )
                        if expected_order_id and expected_order_id != order_id:
                            return Response({"detail": "Cashfree order id mismatch."}, status=status.HTTP_400_BAD_REQUEST)

                        service = get_cashfree_service()
                        if not service.is_configured:
                            return Response(
                                {"detail": "Cashfree is not configured on server."},
                                status=status.HTTP_503_SERVICE_UNAVAILABLE,
                            )

                        try:
                            payments = service.fetch_payments(order_id)
                        except CashfreeServiceError as exc:
                            return Response(
                                {"detail": f"Unable to verify Cashfree payment: {exc}"},
                                status=status.HTTP_502_BAD_GATEWAY,
                            )

                        successful = next(
                            (p for p in payments if str(p.get("payment_status") or "").upper() == "SUCCESS"),
                            None,
                        )
                        if successful is None:
                            incr_counter("failed_payments_total", 1)
                            observe_event(
                                "payment_verification_failed",
                                reason="cashfree_payment_not_captured",
                                tournament_id=str(tournament.id),
                                transaction_id=str(payment_tx.id),
                                payment_order_id=order_id,
                            )
                            payment_tx.status = Transaction.Status.FAILED
                            payment_tx.metadata = _tx_metadata(
                                metadata,
                                {
                                    "failure_reason": "No successful Cashfree payment found for order",
                                    "cashfree_order_id": order_id,
                                },
                            )
                            payment_tx.save(update_fields=["status", "metadata"])
                            return Response(
                                {"detail": "Cashfree payment not captured."},
                                status=status.HTTP_400_BAD_REQUEST,
                            )

                        paid_amount = float(successful.get("payment_amount") or 0)
                        payment_id = str(successful.get("cf_payment_id") or "")
                        expected_total = int(metadata.get("total_amount") or payment_tx.amount or pricing.total_amount)

                        if int(round(paid_amount)) != int(expected_total):
                            incr_counter("failed_payments_total", 1)
                            observe_event(
                                "payment_verification_failed",
                                reason="cashfree_amount_mismatch",
                                tournament_id=str(tournament.id),
                                transaction_id=str(payment_tx.id),
                                payment_order_id=order_id,
                            )
                            payment_tx.status = Transaction.Status.FAILED
                            payment_tx.metadata = _tx_metadata(
                                metadata,
                                {
                                    "failure_reason": (
                                        f"Amount mismatch: expected {expected_total}, got {paid_amount}"
                                    ),
                                    "cashfree_order_id": order_id,
                                    "cf_payment_id": payment_id,
                                },
                            )
                            payment_tx.save(update_fields=["status", "metadata"])
                            return Response(
                                {"detail": "Paid amount does not match expected payable amount."},
                                status=status.HTTP_400_BAD_REQUEST,
                            )

                        payment_tx.status = Transaction.Status.SUCCESS
                        payment_tx.external_reference = payment_id or order_id
                        payment_tx.metadata = _tx_metadata(
                            metadata,
                            {
                                "cashfree_order_id": order_id,
                                "cf_payment_id": payment_id,
                                "payment_method": "cashfree",
                                "original_entry_fee": int(metadata.get("original_entry_fee") or locked_tournament.entry_fee or 0),
                                "base_amount": int(metadata.get("base_amount") or pricing.base_amount),
                                "fee_percent": str(metadata.get("fee_percent") or pricing.fee_percent),
                                "fee_amount": int(metadata.get("fee_amount") or pricing.fee_amount),
                                "total_amount": int(metadata.get("total_amount") or pricing.total_amount),
                                "currency": str(metadata.get("currency") or "INR"),
                            },
                        )
                        payment_tx.save(update_fields=["status", "external_reference", "metadata"])
                    else:
                        if not order_id:
                            order_id = expected_order_id
                        payment_tx.external_reference = payment_id or payment_tx.external_reference or order_id
                        payment_tx.metadata = _tx_metadata(
                            metadata,
                            {
                                "cashfree_order_id": order_id,
                                "cf_payment_id": payment_id,
                                "payment_method": "cashfree",
                                "original_entry_fee": int(metadata.get("original_entry_fee") or locked_tournament.entry_fee or 0),
                                "base_amount": int(metadata.get("base_amount") or pricing.base_amount),
                                "fee_percent": str(metadata.get("fee_percent") or pricing.fee_percent),
                                "fee_amount": int(metadata.get("fee_amount") or pricing.fee_amount),
                                "total_amount": int(metadata.get("total_amount") or pricing.total_amount),
                                "currency": str(metadata.get("currency") or "INR"),
                            },
                        )
                        payment_tx.save(update_fields=["external_reference", "metadata"])

                    payment_reference = payment_id or order_id

                registration_team = (
                    _get_or_create_solo_registration_team(user=payer, tournament=locked_tournament)
                    if locked_tournament.team_size == Tournament.TeamSize.SOLO
                    else captain_team
                )
                if registration_team is None:
                    return Response(
                        {"detail": "A valid team is required for this tournament format."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                registration = Registration.objects.create(
                    tournament=locked_tournament,
                    team=registration_team,
                    slot_number=current_filled_slots + 1,
                    payment_status=payment_status,
                    approval_status=approval_status,
                )
                registration_team.tournament = locked_tournament
                registration_team.save(update_fields=["tournament"])

                if locked_tournament.entry_fee > 0 and pricing.base_amount > 0:
                    org_before, org_after = _wallet_credit(organizer, amount=pricing.base_amount)
                    organizer_wallet_before = int(org_before)
                    organizer_wallet_after = int(org_after)
                    Transaction.objects.create(
                        user=organizer,
                        tournament=locked_tournament,
                        type=Transaction.Type.TOURNAMENT_COLLECTION,
                        status=Transaction.Status.SUCCESS,
                        amount=pricing.base_amount,
                        description=f"Tournament entry collected: {tournament.title}",
                        external_reference=payment_reference,
                        metadata={
                            "registration_id": str(registration.id),
                            "source_user_id": str(payer.id),
                            "payment_method": payment_method,
                            "original_entry_fee": int(locked_tournament.entry_fee or 0),
                            **promo_application.metadata(amount_unit="paise"),
                            "base_amount": pricing.base_amount,
                            "fee_percent": str(pricing.fee_percent),
                            "fee_amount": pricing.fee_amount,
                            "total_amount": pricing.total_amount,
                            "wallet_before": org_before,
                            "wallet_after": org_after,
                        },
                    )

                if payment_tx is not None:
                    payment_tx.metadata = _tx_metadata(
                        payment_tx.metadata,
                        {"registration_id": str(registration.id)},
                    )
                    payment_tx.save(update_fields=["metadata"])
                    if promo_application is not None and promo_application.promo is not None:
                        finalize_promo_redemption(
                            application=promo_application,
                            user=payer,
                            transaction=payment_tx,
                            metadata={"registration_id": str(registration.id), "tournament_id": str(locked_tournament.id)},
                        )

                Tournament.objects.filter(id=locked_tournament.id).update(
                    filled_slots=current_filled_slots + 1
                )
                locked_tournament.refresh_from_db(fields=["filled_slots", "updated_at"])
                tournament = locked_tournament
        except serializers.ValidationError as exc:
            return Response({"detail": str(exc.detail)}, status=status.HTTP_400_BAD_REQUEST)

        bracket_url = f"{settings.APP_BASE_URL}/tournaments/{tournament.id}"
        send_tournament_registration_confirmed_email(
            user=user,
            tournament=tournament,
            team_name=registration.team.name,
            registration_id=str(registration.id),
            bracket_url=bracket_url,
            schedule_label=tournament_schedule_label(tournament),
            entry_fee=tournament.entry_fee,
            transaction_id=str(payment_tx.id) if payment_tx else None,
            payment_reference=payment_reference,
        )

        if tournament.entry_fee > 0:
            send_entry_fee_paid_email(
                user=user,
                tournament=tournament,
                amount=pricing.base_amount,
                transaction_id=str(payment_tx.id) if payment_tx else "-",
                payment_reference=payment_reference or "-",
                fee_amount=pricing.fee_amount,
                total_amount=pricing.total_amount,
            )

        invoice_number: str | None = None
        if payment_tx is not None and payment_tx.status == Transaction.Status.SUCCESS:
            try:
                issued_invoice = generate_and_send_invoice_for_transaction(str(payment_tx.id))
                invoice_number = issued_invoice.invoice_number if issued_invoice else None
            except Exception as exc:  # noqa: BLE001
                logger.exception("Failed to generate/send invoice for transaction %s: %s", payment_tx.id, exc)

        payment_metadata = dict(payment_tx.metadata or {}) if payment_tx is not None else {}
        observe_event(
            "tournament_registration_confirmed",
            user_id=str(user.id),
            tournament_id=str(tournament.id),
            registration_id=str(registration.id),
            transaction_id=str(payment_tx.id) if payment_tx else None,
            payment_order_id=payment_metadata.get("cashfree_order_id") if payment_tx else None,
            payment_reference=payment_reference,
            payment_method=payment_method,
            wallet_before=payment_metadata.get("wallet_before"),
            wallet_after=payment_metadata.get("wallet_after"),
            organizer_wallet_before=organizer_wallet_before,
            organizer_wallet_after=organizer_wallet_after,
        )

        return Response(
            {
                "detail": "Tournament registration confirmed.",
                "registration_id": str(registration.id),
                "approval_status": registration.approval_status,
                "payment_status": registration.payment_status,
                "payment_method": payment_method,
                "transaction_id": str(payment_tx.id) if payment_tx else None,
                "payment_reference": payment_reference,
                "pricing": {
                    "base_amount": pricing.base_amount,
                    "fee_percent": float(pricing.fee_percent),
                    "fee_amount": pricing.fee_amount,
                    "total_amount": pricing.total_amount,
                },
                "promo": _promo_payload(promo_application),
                "invoice_number": invoice_number,
            },
            status=status.HTTP_201_CREATED,
        )


class PlayerTournamentPaymentOrderView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, tournament_id):
        allowed, retry_after = hit_rate_limit("payment_create", str(request.user.id))
        if not allowed:
            return reject_response_for_rule("payment_create", retry_after)

        user = request.user
        tournament = Tournament.objects.filter(id=tournament_id).first()
        if tournament is None:
            return Response({"detail": "Tournament not found."}, status=status.HTTP_404_NOT_FOUND)
        if tournament.entry_fee <= 0:
            return Response(
                {"detail": "This tournament has free entry. No payment order is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        payment_gate_error = _payment_phone_gate_payload(user)
        if payment_gate_error:
            return Response(payment_gate_error, status=status.HTTP_412_PRECONDITION_FAILED)

        captain_team = _get_captain_team_for_registration(user, tournament)
        try:
            _validate_registration_preconditions(user=user, tournament=tournament, captain_team=captain_team)
        except serializers.ValidationError as exc:
            return Response({"detail": str(exc.detail)}, status=status.HTTP_400_BAD_REQUEST)

        service = get_cashfree_service()
        if not service.is_configured:
            return Response(
                {"detail": "Cashfree is not configured on server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        try:
            promo_application = build_promo_application_for_campaigns(
                user=user,
                code=request.data.get("promo_code"),
                campaign_types={PromoCode.CampaignType.ENTRY_FEE, PromoCode.CampaignType.SEASONAL},
                original_amount=int(tournament.entry_fee or 0),
                amount_unit="paise",
            )
        except serializers.ValidationError as exc:
            return Response({"detail": str(exc.detail)}, status=status.HTTP_400_BAD_REQUEST)
        discounted_entry_fee = promo_application.final_amount if promo_application.promo else int(tournament.entry_fee or 0)
        if discounted_entry_fee <= 0:
            return Response(
                {
                    "detail": "Promo covers the full entry fee. Register with promo payment method.",
                    "requires_payment": False,
                    "promo": _promo_payload(promo_application),
                },
                status=status.HTTP_200_OK,
            )
        pricing = calculate_payment_pricing(discounted_entry_fee)

        pending_tx = Transaction.objects.create(
            user=user,
            tournament=tournament,
            type=Transaction.Type.ENTRY_FEE,
            status=Transaction.Status.PENDING,
            amount=pricing.total_amount,
            description=f"Pending entry payment for {tournament.title}",
            metadata={
                "payment_method": "cashfree",
                "team_id": str(captain_team.id) if captain_team is not None else None,
                "purpose": "entry_fee",
                "original_entry_fee": int(tournament.entry_fee or 0),
                **promo_application.metadata(amount_unit="paise"),
                "base_amount": pricing.base_amount,
                "fee_percent": str(pricing.fee_percent),
                "fee_amount": pricing.fee_amount,
                "total_amount": pricing.total_amount,
                "currency": "INR",
            },
        )

        notify_url, return_url = _cashfree_url_bundle(f"/tournaments/{tournament.id}?payment=return")

        try:
            order = service.create_order(
                amount_rupees=pricing.total_amount,
                receipt=f"entry_{str(pending_tx.id).replace('-', '')[:28]}",
                customer_id=str(user.id).replace('-', '')[:40],
                customer_name=user.display_name or user.username or "Player",
                customer_email=user.email or "no-reply@arenadinner.com",
                customer_phone=_normalize_indian_phone(user.phone_number),
                notify_url=notify_url,
                return_url=return_url,
                order_note=f"Entry fee for {tournament.title}"[:200],
                notes={
                    "transaction_id": str(pending_tx.id),
                    "user_id": str(user.id),
                    "tournament_id": str(tournament.id),
                },
            )
        except CashfreeServiceError as exc:
            pending_tx.status = Transaction.Status.FAILED
            pending_tx.metadata = _tx_metadata(pending_tx.metadata, {"failure_reason": str(exc)})
            pending_tx.save(update_fields=["status", "metadata"])
            incr_counter("failed_payments_total", 1)
            observe_event(
                "payment_order_create_failed",
                user_id=str(user.id),
                tournament_id=str(tournament.id),
                transaction_id=str(pending_tx.id),
                failure_reason=str(exc),
            )
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)

        pending_tx.external_reference = order.order_id
        pending_tx.metadata = _tx_metadata(
            pending_tx.metadata,
            {
                "cashfree_order_id": order.order_id,
                "cf_order_id": order.cf_order_id,
                "payment_session_id": order.payment_session_id,
                "currency": order.order_currency,
                "order_amount": order.order_amount,
                "order_status": order.order_status,
            },
        )
        pending_tx.save(update_fields=["external_reference", "metadata"])
        observe_event(
            "payment_order_created",
            user_id=str(user.id),
            tournament_id=str(tournament.id),
            transaction_id=str(pending_tx.id),
            payment_order_id=order.order_id,
            status="pending",
        )

        return Response(
            {
                "transaction_id": str(pending_tx.id),
                "order_id": order.order_id,
                "cf_order_id": order.cf_order_id,
                "payment_session_id": order.payment_session_id,
                "amount": order.order_amount,
                "currency": order.order_currency,
                "name": PlatformSetting.singleton().website_name or "ArenaDinner",
                "description": (
                    f"{tournament.title} entry fee (incl. {pricing.fee_percent}% GST/service fee)"
                    if pricing.fee_amount > 0
                    else f"{tournament.title} entry fee"
                ),
                "prefill": {
                    "name": user.display_name or user.username,
                    "email": user.email,
                    "contact": user.phone_number or "",
                },
                "base_amount": pricing.base_amount,
                "fee_percent": float(pricing.fee_percent),
                "fee_amount": pricing.fee_amount,
                "total_amount": pricing.total_amount,
                "promo": _promo_payload(promo_application),
            },
            status=status.HTTP_201_CREATED,
        )


class PlayerTournamentPaymentFailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, tournament_id):
        tx_id = str(request.data.get("payment_transaction_id") or "").strip()
        if not tx_id:
            return Response({"detail": "payment_transaction_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        payment_tx = (
            Transaction.objects.filter(
                id=tx_id,
                user=request.user,
                tournament_id=tournament_id,
                type=Transaction.Type.ENTRY_FEE,
                status=Transaction.Status.PENDING,
            )
            .order_by("-created_at")
            .first()
        )
        if payment_tx is None:
            return Response({"ok": True, "updated": False})

        reason = str(request.data.get("reason") or "Payment cancelled by user").strip()
        payment_tx.status = Transaction.Status.FAILED
        payment_tx.metadata = _tx_metadata(payment_tx.metadata, {"failure_reason": reason})
        payment_tx.save(update_fields=["status", "metadata"])
        incr_counter("failed_payments_total", 1)
        observe_event(
            "payment_marked_failed",
            user_id=str(request.user.id),
            tournament_id=str(tournament_id),
            transaction_id=str(payment_tx.id),
            payment_order_id=(payment_tx.metadata or {}).get("cashfree_order_id"),
            failure_reason=reason,
        )
        return Response({"ok": True, "updated": True})


class OrganizerRegistrationDecisionView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsOrganizerOrAdminRole]

    def post(self, request, registration_id):
        registration = (
            Registration.objects.filter(id=registration_id)
            .select_related("tournament__organizer", "team__captain")
            .first()
        )
        if registration is None:
            return Response({"detail": "Registration not found."}, status=status.HTTP_404_NOT_FOUND)

        tournament = registration.tournament
        if request.user.role == User.Role.ORGANIZER and tournament.organizer_id != request.user.id:
            return Response({"detail": "Access denied."}, status=status.HTTP_403_FORBIDDEN)

        approval_status = str(request.data.get("approval_status", "")).strip().lower()
        if approval_status not in {Registration.ApprovalStatus.APPROVED, Registration.ApprovalStatus.REJECTED}:
            return Response(
                {"detail": "approval_status must be 'approved' or 'rejected'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        registration.approval_status = approval_status
        registration.save(update_fields=["approval_status"])

        occupied_slots = Registration.objects.filter(tournament=tournament).exclude(
            approval_status=Registration.ApprovalStatus.REJECTED,
        ).count()
        if tournament.filled_slots != occupied_slots:
            tournament.filled_slots = occupied_slots
            tournament.save(update_fields=["filled_slots", "updated_at"])

        if (
            approval_status == Registration.ApprovalStatus.REJECTED
            and registration.payment_status == Registration.PaymentStatus.PAID
            and tournament.entry_fee > 0
        ):
            existing_refund = Transaction.objects.filter(
                user=registration.team.captain,
                tournament=tournament,
                type=Transaction.Type.REFUND,
                description__icontains=str(registration.id),
            ).exists()
            if existing_refund:
                return Response(
                    {
                        "detail": "Registration decision updated.",
                        "registration_id": str(registration.id),
                        "approval_status": registration.approval_status,
                        "payment_status": registration.payment_status,
                    }
                )
            with db_transaction.atomic():
                captain = User.objects.select_for_update().get(id=registration.team.captain_id)
                organizer = User.objects.select_for_update().get(id=tournament.organizer_id)
                organizer_available = int(organizer.deposit_balance or 0)
                if organizer_available < tournament.entry_fee:
                    send_low_balance_alert_email(
                        organizer=organizer,
                        required_amount=tournament.entry_fee,
                        current_balance=organizer_available,
                    )
                    return Response(
                        {
                            "detail": (
                                "Organizer wallet balance is low to process this refund. "
                                "Low balance alert email sent."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                org_before, org_after = _wallet_debit(organizer, amount=tournament.entry_fee)
                cap_before, cap_after = _wallet_credit(captain, amount=tournament.entry_fee)

                Transaction.objects.create(
                    user=organizer,
                    tournament=tournament,
                    type=Transaction.Type.WALLET_DEBIT,
                    status=Transaction.Status.SUCCESS,
                    amount=tournament.entry_fee,
                    description=f"Organizer debit for refund: {tournament.title}",
                    external_reference=f"RFN-ORG-{timezone.now().strftime('%y%m%d%H%M%S')}",
                    metadata={
                        "registration_id": str(registration.id),
                        "wallet_before": org_before,
                        "wallet_after": org_after,
                        "reason": "Team rejected refund",
                    },
                )

                transaction = Transaction.objects.create(
                    user=captain,
                    tournament=tournament,
                    type=Transaction.Type.REFUND,
                    status=Transaction.Status.SUCCESS,
                    amount=tournament.entry_fee,
                    description=f"Refund initiated for {tournament.title} (team rejected, registration {registration.id})",
                    external_reference=f"RFN-{timezone.now().strftime('%y%m%d%H%M%S')}",
                    metadata={
                        "registration_id": str(registration.id),
                        "reason": "Team rejected",
                        "wallet_before": cap_before,
                        "wallet_after": cap_after,
                    },
                )
                registration.payment_status = Registration.PaymentStatus.REFUNDED
                registration.save(update_fields=["payment_status"])

            send_refund_initiated_email(
                user=registration.team.captain,
                tournament=tournament,
                amount=tournament.entry_fee,
                transaction_id=str(transaction.id),
                reason="Team registration was rejected.",
            )

        return Response(
            {
                "detail": "Registration decision updated.",
                "registration_id": str(registration.id),
                "approval_status": registration.approval_status,
                "payment_status": registration.payment_status,
            }
        )


class PlayerTeamsView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def get(self, request):
        user = request.user
        teams = (
            Team.objects.filter(Q(captain=user) | Q(members__user=user))
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .distinct()
        )

        payload = [serialize_player_team(team, user) for team in teams]
        is_already_in_team = Team.objects.filter(captain=user).exists() or TeamMember.objects.filter(user=user).exists()
        player_can_join_team = user.role == User.Role.PLAYER and not is_already_in_team
        pending_captaincy_request = (
            CaptaincyRequest.objects.filter(user=user, status=CaptaincyRequest.Status.PENDING)
            .order_by("-created_at")
            .first()
        )

        can_create_team = (
            user.role == User.Role.CAPTAIN
            and not is_already_in_team
        )
        can_request_captaincy = (
            user.role == User.Role.PLAYER
            and not is_already_in_team
            and pending_captaincy_request is None
        )
        incoming_invitations = TeamJoinInvitation.objects.filter(
            invited_user=user,
            status=TeamJoinInvitation.Status.PENDING,
        ).select_related("team", "invited_user", "invited_by")
        outgoing_join_requests = TeamJoinRequest.objects.filter(
            player=user,
        ).select_related("team", "player", "reviewed_by")[:40]

        return Response(
            {
                "teams": payload,
                "incoming_invitations": [serialize_team_invitation(invitation) for invitation in incoming_invitations],
                "outgoing_join_requests": [serialize_team_join_request(item) for item in outgoing_join_requests],
                "can_create_team": can_create_team,
                "can_request_captaincy": can_request_captaincy,
                "captain_assignment_required": user.role != User.Role.CAPTAIN,
                "pending_captaincy_request": (
                    serialize_captaincy_request(pending_captaincy_request)
                    if pending_captaincy_request
                    else None
                ),
                "team_constraints": {
                    "min_members": TEAM_MIN_MEMBERS,
                    "max_members": TEAM_MAX_MEMBERS,
                },
            }
        )

    def post(self, request):
        user = request.user
        name = str(request.data.get("name", "")).strip()
        tag_raw = request.data.get("tag")
        tag = str(tag_raw).strip() if tag_raw is not None else ""
        logo_raw = request.data.get("logo_url")
        logo_url: str | None = None

        if user.role not in {User.Role.PLAYER, User.Role.CAPTAIN}:
            return Response(
                {"detail": "Only player or captain accounts can create/request teams."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if not name:
            return Response({"detail": "Team name is required."}, status=status.HTTP_400_BAD_REQUEST)
        if len(name) > 120:
            return Response(
                {"detail": "Team name must be at most 120 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if tag and len(tag) > 24:
            return Response(
                {"detail": "Team tag must be at most 24 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if logo_raw is not None:
            normalized_logo = str(logo_raw).strip()
            if normalized_logo:
                try:
                    logo_url = serializers.URLField().run_validation(normalized_logo)
                except serializers.ValidationError:
                    return Response(
                        {"detail": "Team logo must be a valid URL."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

        if Team.objects.filter(captain=user).exists():
            return Response(
                {"detail": "You already captain a team."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if TeamMember.objects.filter(user=user).exists():
            return Response(
                {"detail": "You are already part of a team and cannot create another one."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if user.role == User.Role.PLAYER:
            existing_request = (
                CaptaincyRequest.objects.filter(user=user, status=CaptaincyRequest.Status.PENDING)
                .order_by("-created_at")
                .first()
            )
            if existing_request:
                existing_request.requested_team_name = name
                existing_request.requested_team_tag = tag or None
                existing_request.save(update_fields=["requested_team_name", "requested_team_tag", "updated_at"])
                return Response(
                    {
                        "detail": "Captaincy request is already pending. Updated with your latest team details.",
                        "captaincy_request": serialize_captaincy_request(existing_request),
                    },
                    status=status.HTTP_202_ACCEPTED,
                )

            captaincy_request = CaptaincyRequest.objects.create(
                user=user,
                requested_team_name=name,
                requested_team_tag=tag or None,
            )
            return Response(
                {
                    "detail": "Captaincy request submitted. Admin will review it before team creation.",
                    "captaincy_request": serialize_captaincy_request(captaincy_request),
                },
                status=status.HTTP_202_ACCEPTED,
            )

        team = Team.objects.create(
            name=name,
            tag=tag or None,
            logo_url=logo_url,
            captain=user,
        )
        TeamMember.objects.create(
            team=team,
            user=user,
            in_game_name=user.username,
        )

        team = (
            Team.objects.filter(id=team.id)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )

        return Response(
            {"team": serialize_player_team(team, request.user)},
            status=status.HTTP_201_CREATED,
        )


class PlayerTeamUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, max_length=120, allow_blank=False)
    tag = serializers.CharField(required=False, max_length=24, allow_blank=True, allow_null=True)
    logo_url = serializers.URLField(required=False, allow_blank=True, allow_null=True)


class PlayerTeamDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def patch(self, request, team_id):
        team = Team.objects.filter(id=team_id, captain=request.user).first()
        if team is None:
            return Response(
                {"detail": "Team not found or you are not the captain."},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = PlayerTeamUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data
        if not validated:
            return Response(
                {"detail": "No team fields provided to update."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        update_fields: list[str] = []
        if "name" in validated:
            team.name = validated["name"]
            update_fields.append("name")
        if "tag" in validated:
            team.tag = (validated.get("tag") or "").strip() or None
            update_fields.append("tag")
        if "logo_url" in validated:
            team.logo_url = (validated.get("logo_url") or "").strip() or None
            update_fields.append("logo_url")

        if update_fields:
            team.save(update_fields=update_fields)

        updated_team = (
            Team.objects.filter(id=team.id)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )
        return Response(
            {
                "detail": "Team updated successfully.",
                "team": serialize_player_team(updated_team, request.user),
            }
        )


class PlayerTeamCandidateSearchView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def get(self, request, team_id):
        from accounts.models import User

        team = Team.objects.filter(id=team_id, captain=request.user).first()
        if team is None:
            return Response(
                {"detail": "Team not found or you are not the captain."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if TeamMember.objects.filter(team=team).count() >= TEAM_MAX_MEMBERS:
            return Response(
                {
                    "results": [],
                    "detail": f"Team already has maximum {TEAM_MAX_MEMBERS} players.",
                    "team_full": True,
                }
            )

        query = str(request.query_params.get("q", "")).strip()
        if len(query) < 2:
            return Response({"results": []})

        users = User.objects.filter(
            Q(username__icontains=query) | Q(email__icontains=query)
        ).order_by("username")[:10]

        current_team_member_ids = set(
            TeamMember.objects.filter(team=team).values_list("user_id", flat=True)
        )
        other_team_member_ids = set(
            TeamMember.objects.exclude(team=team).values_list("user_id", flat=True)
        )
        other_team_captain_ids = set(
            Team.objects.exclude(id=team.id).values_list("captain_id", flat=True)
        )
        pending_invitation_user_ids = set(
            TeamJoinInvitation.objects.filter(
                team=team,
                status=TeamJoinInvitation.Status.PENDING,
            ).values_list("invited_user_id", flat=True)
        )

        results = []
        for user in users:
            if user.id == request.user.id:
                continue

            eligible = True
            reason = ""

            if user.role != User.Role.PLAYER:
                eligible = False
                reason = "Only player accounts can be invited."
            elif user.id in current_team_member_ids:
                eligible = False
                reason = "User is already in this team."
            elif user.id in other_team_member_ids or user.id in other_team_captain_ids:
                eligible = False
                reason = "User is already in another team."
            elif user.id in pending_invitation_user_ids:
                eligible = False
                reason = "Join invitation already pending for this player."

            results.append(
                {
                    "id": str(user.id),
                    "username": user.username,
                    "email": user.email,
                    "avatar_url": user.avatar_url,
                    "eligible": eligible,
                    "reason": reason,
                }
            )

        return Response({"results": results})


class PlayerTeamSearchView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def get(self, request):
        user = request.user
        query = str(request.query_params.get("q", "")).strip()

        teams_qs = (
            Team.objects.select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .annotate(member_count=Count("members", distinct=True))
        )
        if query:
            search_query = SearchQuery(query, search_type="plain", config="simple")
            teams_qs = (
                teams_qs.annotate(
                    rank=SearchRank("search_vector", search_query),
                    similarity=TrigramSimilarity("name", query),
                )
                .filter(
                    Q(rank__gt=0)
                    | Q(similarity__gt=0.2)
                    | Q(name__icontains=query)
                    | Q(tag__icontains=query)
                    | Q(captain__username__icontains=query)
                )
                .order_by("-rank", "-similarity", "name")
            )
        else:
            teams_qs = teams_qs.order_by("name")
        teams = list(teams_qs[:120])

        is_already_in_team = Team.objects.filter(captain=user).exists() or TeamMember.objects.filter(user=user).exists()
        player_can_join_team = user.role == User.Role.PLAYER and not is_already_in_team
        invitation_team_ids = set(
            TeamJoinInvitation.objects.filter(
                invited_user=user,
                status=TeamJoinInvitation.Status.PENDING,
            ).values_list("team_id", flat=True)
        )

        team_ids = [team.id for team in teams]
        join_requests = TeamJoinRequest.objects.filter(player=user, team_id__in=team_ids).order_by("-created_at")
        latest_by_team: dict[str, TeamJoinRequest] = {}
        for join_request in join_requests:
            key = str(join_request.team_id)
            if key not in latest_by_team:
                latest_by_team[key] = join_request

        results = []
        for team in teams:
            member_count = team.member_count  # annotated above — no extra query
            open_slots = max(0, TEAM_MAX_MEMBERS - member_count)
            latest_request = latest_by_team.get(str(team.id))
            has_pending_request = latest_request is not None and latest_request.status == TeamJoinRequest.Status.PENDING
            has_pending_invitation = team.id in invitation_team_ids

            can_request_join = (
                player_can_join_team
                and open_slots > 0
                and not has_pending_request
                and not has_pending_invitation
            )

            results.append(
                {
                    "id": str(team.id),
                    "name": team.name,
                    "tag": team.tag,
                    "logo_url": team.logo_url,
                    "captain": {
                        "id": str(team.captain_id),
                        "username": team.captain.username,
                        "avatar_url": team.captain.avatar_url,
                        "display_name": team.captain.display_name,
                    },
                    "member_count": member_count,
                    "max_members_allowed": TEAM_MAX_MEMBERS,
                    "open_slots": open_slots,
                    "is_full": open_slots <= 0,
                    "tournament": (
                        {
                            "id": str(team.tournament_id),
                            "title": team.tournament.title,
                            "status": team.tournament.status,
                            "game": team.tournament.game,
                        }
                        if team.tournament is not None
                        else None
                    ),
                    "can_request_join": can_request_join,
                    "has_pending_invitation": has_pending_invitation,
                    "latest_join_request": (
                        {
                            "id": str(latest_request.id),
                            "status": latest_request.status,
                            "created_at": latest_request.created_at,
                            "updated_at": latest_request.updated_at,
                            "review_note": latest_request.review_note,
                        }
                        if latest_request is not None
                        else None
                    ),
                }
            )

        return Response(
            {
                "results": results,
                "team_constraints": {
                    "min_members": TEAM_MIN_MEMBERS,
                    "max_members": TEAM_MAX_MEMBERS,
                },
                "player_can_join_team": player_can_join_team,
            }
        )


class PlayerTeamJoinRequestCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, team_id):
        team = Team.objects.filter(id=team_id).select_related("captain", "tournament").first()
        if team is None:
            return Response({"detail": "Team not found."}, status=status.HTTP_404_NOT_FOUND)

        player = request.user
        if player.role != User.Role.PLAYER:
            return Response(
                {"detail": "Only player accounts can send join requests."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if player.id == team.captain_id:
            return Response(
                {"detail": "You cannot send join request to your own team."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if Team.objects.filter(captain=player).exists() or TeamMember.objects.filter(user=player).exists():
            return Response(
                {"detail": "You are already part of a team. Leave current team before requesting another."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        team_member_count = TeamMember.objects.filter(team=team).count()
        if team_member_count >= TEAM_MAX_MEMBERS:
            return Response(
                {"detail": f"Team already has maximum {TEAM_MAX_MEMBERS} players."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        pending_invitation_exists = TeamJoinInvitation.objects.filter(
            team=team,
            invited_user=player,
            status=TeamJoinInvitation.Status.PENDING,
        ).exists()
        if pending_invitation_exists:
            return Response(
                {"detail": "Captain has already invited you. Please accept/decline that invitation from My Team page."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        in_game_name = str(request.data.get("in_game_name", "")).strip()
        message = str(request.data.get("message", "")).strip()
        if in_game_name and len(in_game_name) > 120:
            return Response(
                {"detail": "In-game name must be at most 120 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if message and len(message) > 255:
            return Response(
                {"detail": "Message must be at most 255 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        existing_pending = TeamJoinRequest.objects.filter(
            team=team,
            player=player,
            status=TeamJoinRequest.Status.PENDING,
        ).select_related("team", "player", "reviewed_by").first()
        if existing_pending is not None:
            return Response(
                {
                    "detail": "Join request already pending for this team.",
                    "join_request": serialize_team_join_request(existing_pending),
                },
                status=status.HTTP_202_ACCEPTED,
            )

        join_request = TeamJoinRequest.objects.create(
            team=team,
            player=player,
            in_game_name=in_game_name or player.username,
            message=message or None,
            status=TeamJoinRequest.Status.PENDING,
        )

        join_request = TeamJoinRequest.objects.filter(id=join_request.id).select_related("team", "player", "reviewed_by").first()
        return Response(
            {
                "detail": "Join request sent to team captain.",
                "join_request": serialize_team_join_request(join_request),
            },
            status=status.HTTP_201_CREATED,
        )


class PlayerTeamJoinRequestDecisionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["accept", "reject"])
    review_note = serializers.CharField(required=False, allow_blank=True, max_length=255)


class PlayerTeamJoinRequestDecisionView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, team_id, join_request_id):
        team = Team.objects.filter(id=team_id, captain=request.user).first()
        if team is None:
            return Response(
                {"detail": "Team not found or you are not the captain."},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = PlayerTeamJoinRequestDecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        review_note = (serializer.validated_data.get("review_note") or "").strip() or None
        now = timezone.now()

        join_request = TeamJoinRequest.objects.filter(
            id=join_request_id,
            team=team,
            status=TeamJoinRequest.Status.PENDING,
        ).select_related("player", "team", "reviewed_by").first()
        if join_request is None:
            return Response(
                {"detail": "Join request not found or already processed."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if action == "reject":
            join_request.status = TeamJoinRequest.Status.REJECTED
            join_request.reviewed_by = request.user
            join_request.review_note = review_note
            join_request.responded_at = now
            join_request.save(update_fields=["status", "reviewed_by", "review_note", "responded_at", "updated_at"])
            return Response(
                {
                    "detail": "Join request rejected.",
                    "join_request": serialize_team_join_request(join_request),
                }
            )

        with db_transaction.atomic():
            join_request = TeamJoinRequest.objects.select_for_update().filter(
                id=join_request_id,
                team=team,
                status=TeamJoinRequest.Status.PENDING,
            ).select_related("player", "team").first()
            if join_request is None:
                return Response(
                    {"detail": "Join request is no longer pending."},
                    status=status.HTTP_409_CONFLICT,
                )

            player = User.objects.select_for_update().filter(id=join_request.player_id).first()
            if player is None:
                join_request.status = TeamJoinRequest.Status.CANCELLED
                join_request.reviewed_by = request.user
                join_request.review_note = "Player account not found."
                join_request.responded_at = now
                join_request.save(update_fields=["status", "reviewed_by", "review_note", "responded_at", "updated_at"])
                return Response({"detail": "Player account not found."}, status=status.HTTP_400_BAD_REQUEST)

            if Team.objects.filter(captain=player).exclude(id=team.id).exists():
                return Response(
                    {"detail": "Player already captains another team."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if TeamMember.objects.filter(user=player).exclude(team=team).exists():
                return Response(
                    {"detail": "Player already belongs to another team."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            existing_membership = TeamMember.objects.filter(team=team, user=player).first()
            if existing_membership is None:
                team_member_count = TeamMember.objects.filter(team=team).count()
                if team_member_count >= TEAM_MAX_MEMBERS:
                    return Response(
                        {"detail": f"Team already has maximum {TEAM_MAX_MEMBERS} players."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                TeamMember.objects.create(
                    team=team,
                    user=player,
                    in_game_name=join_request.in_game_name or player.username,
                )

            join_request.status = TeamJoinRequest.Status.ACCEPTED
            join_request.reviewed_by = request.user
            join_request.review_note = review_note
            join_request.responded_at = now
            join_request.save(update_fields=["status", "reviewed_by", "review_note", "responded_at", "updated_at"])

            TeamJoinRequest.objects.filter(
                player=player,
                status=TeamJoinRequest.Status.PENDING,
            ).exclude(id=join_request.id).update(
                status=TeamJoinRequest.Status.REJECTED,
                reviewed_by=request.user,
                review_note="Auto-rejected: player joined another team.",
                responded_at=now,
                updated_at=now,
            )

            TeamJoinInvitation.objects.filter(
                invited_user=player,
                status=TeamJoinInvitation.Status.PENDING,
            ).update(
                status=TeamJoinInvitation.Status.DECLINED,
                responded_at=now,
                updated_at=now,
            )

        team = (
            Team.objects.filter(id=team.id)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )
        join_request = TeamJoinRequest.objects.filter(id=join_request.id).select_related("player", "team", "reviewed_by").first()
        return Response(
            {
                "detail": "Join request accepted and player added to roster.",
                "team": serialize_player_team(team, request.user),
                "join_request": serialize_team_join_request(join_request),
            }
        )


class PlayerTeamMemberCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, team_id):
        from accounts.models import User

        team = (
            Team.objects.filter(id=team_id, captain=request.user)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )
        if team is None:
            return Response(
                {"detail": "Team not found or you are not the captain."},
                status=status.HTTP_404_NOT_FOUND,
            )

        team_member_count = TeamMember.objects.filter(team=team).count()
        if team_member_count >= TEAM_MAX_MEMBERS:
            return Response(
                {"detail": f"Team already has maximum {TEAM_MAX_MEMBERS} players."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        identifier = str(request.data.get("identifier", "")).strip()
        in_game_name = str(request.data.get("in_game_name", "")).strip()

        if not identifier:
            return Response(
                {"detail": "Player username or email is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not in_game_name:
            return Response(
                {"detail": "In-game name is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(in_game_name) > 120:
            return Response(
                {"detail": "In-game name must be at most 120 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        teammate = User.objects.filter(
            Q(username__iexact=identifier) | Q(email__iexact=identifier)
        ).first()
        if teammate is None:
            return Response(
                {"detail": "User not found. Player must register on this platform first."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if teammate.id == request.user.id:
            return Response(
                {"detail": "You are already in your team."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if teammate.role != User.Role.PLAYER:
            return Response(
                {"detail": "Only player accounts can be invited as teammates."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        already_member_elsewhere = TeamMember.objects.filter(user=teammate).exclude(team=team).exists()
        is_captain_elsewhere = Team.objects.filter(captain=teammate).exclude(id=team.id).exists()
        if already_member_elsewhere or is_captain_elsewhere:
            return Response(
                {"detail": "This user is already part of another team."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if TeamMember.objects.filter(team=team, user=teammate).exists():
            return Response(
                {"detail": "This user is already in your team."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        invitation = TeamJoinInvitation.objects.filter(
            team=team,
            invited_user=teammate,
            status=TeamJoinInvitation.Status.PENDING,
        ).select_related("team", "invited_user", "invited_by").first()

        if invitation is None:
            try:
                invitation = TeamJoinInvitation.objects.create(
                    team=team,
                    invited_user=teammate,
                    invited_by=request.user,
                    in_game_name=in_game_name,
                    status=TeamJoinInvitation.Status.PENDING,
                )
            except IntegrityError:
                invitation = TeamJoinInvitation.objects.filter(
                    team=team,
                    invited_user=teammate,
                    status=TeamJoinInvitation.Status.PENDING,
                ).select_related("team", "invited_user", "invited_by").first()

        team = (
            Team.objects.filter(id=team.id)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )

        return Response(
            {
                "detail": "Join invitation sent. Player must accept before joining the roster.",
                "team": serialize_player_team(team, request.user),
                "invitation": serialize_team_invitation(invitation),
            },
            status=status.HTTP_202_ACCEPTED,
        )


class PlayerTeamMemberRemoveView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def delete(self, request, team_id, member_id):
        team = (
            Team.objects.filter(id=team_id, captain=request.user)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )
        if team is None:
            return Response(
                {"detail": "Team not found or you are not the captain."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if str(team.captain_id) == str(member_id):
            return Response(
                {"detail": "Captain cannot remove themself from roster."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        membership = TeamMember.objects.select_related("user").filter(team=team, user_id=member_id).first()
        if membership is None:
            return Response(
                {"detail": "Teammate not found in this roster."},
                status=status.HTTP_404_NOT_FOUND,
            )

        removed_username = membership.user.username
        membership.delete()

        team = (
            Team.objects.filter(id=team.id)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )
        return Response(
            {
                "detail": f"{removed_username} removed from roster.",
                "team": serialize_player_team(team, request.user),
            }
        )


class PlayerTeamInvitationRespondSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["accept", "decline"])


class PlayerTeamInvitationRespondView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, invitation_id):
        serializer = PlayerTeamInvitationRespondSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]

        invitation = TeamJoinInvitation.objects.filter(
            id=invitation_id,
            invited_user=request.user,
            status=TeamJoinInvitation.Status.PENDING,
        ).select_related("team", "invited_user", "invited_by", "team__captain", "team__tournament").first()
        if invitation is None:
            return Response(
                {"detail": "Invitation not found or already responded."},
                status=status.HTTP_404_NOT_FOUND,
            )

        now = timezone.now()
        if action == "decline":
            invitation.status = TeamJoinInvitation.Status.DECLINED
            invitation.responded_at = now
            invitation.updated_at = now
            invitation.save(update_fields=["status", "responded_at", "updated_at"])
            return Response({"detail": "Invitation declined."})

        with db_transaction.atomic():
            invitation = TeamJoinInvitation.objects.select_for_update().filter(
                id=invitation_id,
                invited_user=request.user,
                status=TeamJoinInvitation.Status.PENDING,
            ).select_related("team", "invited_user", "invited_by", "team__captain").first()
            if invitation is None:
                return Response(
                    {"detail": "Invitation is no longer pending."},
                    status=status.HTTP_409_CONFLICT,
                )

            team = Team.objects.select_for_update().filter(id=invitation.team_id).first()
            if team is None:
                invitation.status = TeamJoinInvitation.Status.CANCELLED
                invitation.responded_at = now
                invitation.updated_at = now
                invitation.save(update_fields=["status", "responded_at", "updated_at"])
                return Response({"detail": "Team no longer exists."}, status=status.HTTP_400_BAD_REQUEST)

            user = User.objects.select_for_update().get(id=request.user.id)

            if Team.objects.filter(captain=user).exclude(id=team.id).exists():
                return Response(
                    {"detail": "You already captain another team."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if TeamMember.objects.filter(user=user).exclude(team=team).exists():
                return Response(
                    {"detail": "You already belong to another team."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            existing_membership = TeamMember.objects.filter(team=team, user=user).first()
            if existing_membership is None:
                team_member_count = TeamMember.objects.filter(team=team).count()
                if team_member_count >= TEAM_MAX_MEMBERS:
                    return Response(
                        {"detail": f"Team already has maximum {TEAM_MAX_MEMBERS} players."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                TeamMember.objects.create(
                    team=team,
                    user=user,
                    in_game_name=invitation.in_game_name or user.username,
                )

            invitation.status = TeamJoinInvitation.Status.ACCEPTED
            invitation.responded_at = now
            invitation.updated_at = now
            invitation.save(update_fields=["status", "responded_at", "updated_at"])

            TeamJoinInvitation.objects.filter(
                invited_user=user,
                status=TeamJoinInvitation.Status.PENDING,
            ).exclude(id=invitation.id).update(
                status=TeamJoinInvitation.Status.DECLINED,
                responded_at=now,
                updated_at=now,
            )

        team = (
            Team.objects.filter(id=invitation.team_id)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )
        return Response(
            {
                "detail": "Invitation accepted. You have joined the team.",
                "team": serialize_player_team(team, request.user),
            }
        )


class PlayerTeamLeaveView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, team_id):
        team = Team.objects.filter(id=team_id).select_related("captain").first()
        if team is None:
            return Response({"detail": "Team not found."}, status=status.HTTP_404_NOT_FOUND)

        if team.captain_id == request.user.id:
            return Response(
                {"detail": "Captain cannot leave the team. Transfer captaincy first."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        membership = TeamMember.objects.filter(team=team, user=request.user).first()
        if membership is None:
            return Response({"detail": "You are not a member of this team."}, status=status.HTTP_404_NOT_FOUND)

        membership.delete()
        return Response({"detail": "You left the team successfully.", "team_id": str(team.id)})


class PlayerTeamCaptainTransferView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request, team_id):
        team = (
            Team.objects.filter(id=team_id, captain=request.user)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )
        if team is None:
            return Response(
                {"detail": "Team not found or you are not the captain."},
                status=status.HTTP_404_NOT_FOUND,
            )

        teammate_id = str(request.data.get("teammate_id", "")).strip()
        if not teammate_id:
            return Response(
                {"detail": "teammate_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if teammate_id == str(request.user.id):
            return Response(
                {"detail": "Captaincy can only be transferred to another teammate."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        teammate_member = TeamMember.objects.select_related("user").filter(team=team, user_id=teammate_id).first()
        if teammate_member is None:
            return Response(
                {"detail": "Selected user is not a teammate in this team."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        new_captain = teammate_member.user
        if new_captain.role not in {User.Role.PLAYER, User.Role.CAPTAIN}:
            return Response(
                {"detail": "Captaincy can only be transferred to a player teammate."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if Team.objects.filter(captain=new_captain).exclude(id=team.id).exists():
            return Response(
                {"detail": "Selected teammate already captains another team."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        previous_captain = request.user
        team.captain = new_captain
        team.save(update_fields=["captain"])

        if new_captain.role == User.Role.PLAYER:
            new_captain.role = User.Role.CAPTAIN
            new_captain.save(update_fields=["role"])

        if (
            previous_captain.role == User.Role.CAPTAIN
            and not Team.objects.filter(captain=previous_captain).exists()
        ):
            previous_captain.role = User.Role.PLAYER
            previous_captain.save(update_fields=["role"])

        team = (
            Team.objects.filter(id=team.id)
            .select_related("captain", "tournament")
            .prefetch_related(*TEAM_PREFETCH_FIELDS)
            .first()
        )

        return Response(
            {
                "detail": "Captaincy transferred successfully.",
                "team": serialize_player_team(team, request.user),
            }
        )


class PlayerWalletView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        transaction_qs = (
            Transaction.objects.filter(user=user).select_related("tournament", "invoice").order_by("-created_at")
        )
        settled_qs = transaction_qs.filter(status=Transaction.Status.SUCCESS)

        prize_total = (
            settled_qs.filter(type=Transaction.Type.PRIZE_PAYOUT)
            .aggregate(total=Sum("amount"))
            .get("total")
            or 0
        )
        entry_total = (
            settled_qs.filter(type=Transaction.Type.ENTRY_FEE)
            .aggregate(total=Sum("amount"))
            .get("total")
            or 0
        )
        deposit_total = (
            settled_qs.filter(type=Transaction.Type.DEPOSIT)
            .aggregate(total=Sum("amount"))
            .get("total")
            or 0
        )
        referral_total = (
            settled_qs.filter(type=Transaction.Type.REFERRAL_BONUS)
            .aggregate(total=Sum("amount"))
            .get("total")
            or 0
        )

        transactions = list(transaction_qs[:40])
        withdrawals = (
            WithdrawalRequest.objects.filter(user=user)
            .select_related("processed_by")
            .order_by("-requested_at")[:40]
        )
        withdrawal_snapshot = _withdrawal_usage_snapshot(user)
        setting = PlatformSetting.singleton()
        kyc_enabled = bool(setting.kyc_enabled)
        phone_otp_supported = _is_phone_otp_supported()
        withdrawal_otp_verification_enabled = bool(setting.withdrawal_otp_verification_enabled)

        from kyc.models import KYCProfile, PhoneVerification

        try:
            kyc = user.kyc_profile
            kyc_status = kyc.status
            kyc_verified = bool(kyc.is_verified)
        except KYCProfile.DoesNotExist:
            kyc_status = KYCProfile.Status.NOT_STARTED
            kyc_verified = False

        latest_verified_phone = (
            PhoneVerification.objects.filter(
                user=user,
                status=PhoneVerification.Status.VERIFIED,
            )
            .order_by("-verified_at")
            .first()
        )
        phone_verified = latest_verified_phone is not None
        phone_verification_session_id = str(latest_verified_phone.id) if latest_verified_phone else None

        winning_history_qs = (
            settled_qs.filter(type=Transaction.Type.PRIZE_PAYOUT)
            .select_related("tournament")
            .order_by("-created_at")[:40]
        )

        return Response(
            {
                "wallet_balance": int(user.wallet_balance or 0),
                "deposit_balance": int(user.deposit_balance or 0),
                "winning_balance": int(user.winning_balance or 0),
                "summary": {
                    "prize_total": prize_total,
                    "entry_total": entry_total,
                    "deposit_total": deposit_total,
                    "referral_total": referral_total,
                },
                "withdrawal_limits": _withdrawal_limits_payload(withdrawal_snapshot),
                "topup_enabled": bool(get_cashfree_service().is_configured),
                "kyc_mode": "full" if kyc_enabled else "phone_only",
                "kyc_enabled": kyc_enabled,
                "kyc_status": kyc_status,
                "kyc_verified": kyc_verified,
                "kyc_required": kyc_enabled and not kyc_verified,
                "phone_otp_supported": phone_otp_supported,
                "phone_verification_required": (
                    (not kyc_enabled)
                    and phone_otp_supported
                    and withdrawal_otp_verification_enabled
                ),
                "withdrawal_otp_verification_enabled": withdrawal_otp_verification_enabled,
                "phone_verified": phone_verified,
                "phone_verification_session_id": phone_verification_session_id,
                "admin_upi": setting.withdrawal_admin_upi if not kyc_enabled else None,
                "withdrawals": WithdrawalRequestSerializer(withdrawals, many=True).data,
                "winning_history": [
                    {
                        "id": str(tx.id),
                        "amount": tx.amount,
                        "position": int((tx.metadata or {}).get("position") or 0) or None,
                        "match_id": (tx.metadata or {}).get("match_id"),
                        "team_id": (tx.metadata or {}).get("team_id"),
                        "description": tx.description,
                        "created_at": tx.created_at,
                        "tournament": (
                            {
                                "id": str(tx.tournament_id),
                                "title": tx.tournament.title,
                            }
                            if tx.tournament is not None
                            else None
                        ),
                    }
                    for tx in winning_history_qs
                ],
                "transactions": [
                    {
                        "id": str(transaction.id),
                        "type": transaction.type,
                        "status": transaction.status,
                        "amount": transaction.amount,
                        "description": transaction.description,
                        "external_reference": transaction.external_reference,
                        "metadata": transaction.metadata or {},
                        "invoice_number": (
                            transaction.invoice.invoice_number
                            if hasattr(transaction, "invoice") and transaction.invoice
                            else None
                        ),
                        "invoice_download_url": (
                            f"/api/dashboards/player/wallet/transactions/{transaction.id}/invoice/"
                            if transaction.status == Transaction.Status.SUCCESS
                            and transaction.type in {Transaction.Type.ENTRY_FEE, Transaction.Type.DEPOSIT}
                            else None
                        ),
                        "created_at": transaction.created_at,
                        "tournament": (
                            {
                                "id": str(transaction.tournament_id),
                                "title": transaction.tournament.title,
                            }
                            if transaction.tournament is not None
                            else None
                        ),
                    }
                    for transaction in transactions
                ],
            }
        )


class PlayerWalletStatementDownloadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        date_from = str(request.query_params.get("date_from") or "").strip()
        date_to = str(request.query_params.get("date_to") or "").strip()
        output_format = str(request.query_params.get("format") or "csv").strip().lower()

        queryset = Transaction.objects.filter(user=request.user).select_related("tournament").order_by("-created_at")
        if date_from:
            queryset = queryset.filter(created_at__date__gte=date_from)
        if date_to:
            queryset = queryset.filter(created_at__date__lte=date_to)
        transactions = list(queryset[:1000])

        if output_format == "pdf":
            pdf_bytes = render_wallet_statement_pdf(
                user=request.user,
                transactions=transactions,
                date_from=date_from or None,
                date_to=date_to or None,
            )
            response = HttpResponse(pdf_bytes, content_type="application/pdf")
            response["Content-Disposition"] = 'attachment; filename="wallet-statement.pdf"'
            return response

        stream = StringIO()
        writer = csv.writer(stream)
        writer.writerow(
            [
                "Date",
                "Transaction ID",
                "Type",
                "Status",
                "Amount INR",
                "Amount Paise",
                "Description",
                "Reference",
                "Tournament",
            ]
        )
        for tx in transactions:
            writer.writerow(
                [
                    timezone.localtime(tx.created_at).isoformat(),
                    str(tx.id),
                    tx.type,
                    tx.status,
                    f"{Decimal(int(tx.amount or 0)) / Decimal('100'):.2f}",
                    tx.amount,
                    tx.description,
                    tx.external_reference or "",
                    tx.tournament.title if tx.tournament else "",
                ]
            )

        response = HttpResponse(stream.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="wallet-statement.csv"'
        return response


class PlayerTransactionInvoiceDownloadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, transaction_id):
        invoice = (
            PaymentInvoice.objects.select_related("transaction", "user", "tournament")
            .filter(transaction_id=transaction_id, user=request.user)
            .first()
        )
        if invoice is None:
            tx = (
                Transaction.objects.filter(
                    id=transaction_id,
                    user=request.user,
                    status=Transaction.Status.SUCCESS,
                    type__in=[Transaction.Type.ENTRY_FEE, Transaction.Type.DEPOSIT],
                )
                .select_related("user", "tournament")
                .first()
            )
            if tx is None:
                return Response({"detail": "Invoice not found."}, status=status.HTTP_404_NOT_FOUND)
            invoice = generate_and_send_invoice_for_transaction(str(tx.id))
            if invoice is None:
                return Response({"detail": "Invoice is not available for this transaction."}, status=status.HTTP_404_NOT_FOUND)

        pdf_bytes = render_payment_invoice_pdf(invoice)
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{invoice.invoice_number}.pdf"'
        return response


class PlayerWithdrawalReceiptDownloadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, withdrawal_id):
        withdrawal = (
            WithdrawalRequest.objects.select_related("user", "processed_by")
            .filter(id=withdrawal_id, user=request.user)
            .first()
        )
        if withdrawal is None:
            return Response({"detail": "Withdrawal not found."}, status=status.HTTP_404_NOT_FOUND)

        pdf_bytes = render_payout_receipt_pdf(withdrawal)
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="payout-receipt-{str(withdrawal.id)[:8]}.pdf"'
        return response


class WalletTopupCreateOrderView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        allowed, retry_after = hit_rate_limit("payment_create", str(request.user.id))
        if not allowed:
            return reject_response_for_rule("payment_create", retry_after)

        amount_raw = request.data.get("amount")
        try:
            amount = int(amount_raw)
        except (TypeError, ValueError):
            return Response({"detail": "amount must be an integer."}, status=status.HTTP_400_BAD_REQUEST)

        if amount <= 0:
            return Response({"detail": "amount must be greater than 0."}, status=status.HTTP_400_BAD_REQUEST)
        if amount > 100000:
            return Response({"detail": "amount exceeds max top-up limit (₹100000)."}, status=status.HTTP_400_BAD_REQUEST)

        # Wallet balances and transaction amounts are stored in paise.
        amount_paise = amount * 100
        try:
            promo_application = build_promo_application_for_campaigns(
                user=request.user,
                code=request.data.get("promo_code"),
                campaign_types={
                    PromoCode.CampaignType.WALLET_TOPUP,
                    PromoCode.CampaignType.FIRST_TOPUP_BONUS,
                    PromoCode.CampaignType.SEASONAL,
                },
                original_amount=amount,
                amount_unit="rupees",
            )
        except serializers.ValidationError as exc:
            return Response({"detail": str(exc.detail)}, status=status.HTTP_400_BAD_REQUEST)
        pricing = calculate_payment_pricing(max(0, amount - promo_application.discount_amount))
        if pricing.total_amount <= 0:
            return Response(
                {"detail": "Wallet top-up promo cannot reduce payable amount to zero."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        service = get_cashfree_service()
        if not service.is_configured:
            return Response(
                {"detail": "Cashfree is not configured on server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        tx = Transaction.objects.create(
            user=request.user,
            type=Transaction.Type.DEPOSIT,
            status=Transaction.Status.PENDING,
            amount=amount_paise,
            description="Wallet top-up initiated",
            metadata={
                "payment_method": "cashfree",
                "purpose": "wallet_topup",
                **promo_application.metadata(amount_unit="rupees"),
                "base_amount": pricing.base_amount,
                "original_topup_amount": amount,
                "credited_amount_paise": amount_paise,
                "base_amount_paise": amount_paise,
                "fee_percent": str(pricing.fee_percent),
                "fee_amount": pricing.fee_amount,
                "fee_amount_paise": pricing.fee_amount * 100,
                "total_amount": pricing.total_amount,
                "total_amount_paise": pricing.total_amount * 100,
                "currency": "INR",
            },
        )

        notify_url, return_url = _cashfree_url_bundle("/wallet?payment=return")

        try:
            customer_phone = _normalize_indian_phone(request.user.phone_number)
            if not customer_phone and request.user.role not in {User.Role.PLAYER, User.Role.CAPTAIN}:
                customer_phone = "9999999999"
            order = service.create_order(
                amount_rupees=pricing.total_amount,
                receipt=f"wallet_{str(tx.id).replace('-', '')[:28]}",
                customer_id=str(request.user.id).replace('-', '')[:40],
                customer_name=request.user.display_name or request.user.username or "Player",
                customer_email=request.user.email or "no-reply@arenadinner.com",
                customer_phone=customer_phone,
                notify_url=notify_url,
                return_url=return_url,
                order_note="Wallet top-up",
                notes={
                    "transaction_id": str(tx.id),
                    "user_id": str(request.user.id),
                    "purpose": "wallet_topup",
                },
            )
        except CashfreeServiceError as exc:
            tx.status = Transaction.Status.FAILED
            tx.metadata = _tx_metadata(tx.metadata, {"failure_reason": str(exc)})
            tx.save(update_fields=["status", "metadata"])
            incr_counter("failed_payments_total", 1)
            observe_event(
                "wallet_topup_order_create_failed",
                user_id=str(request.user.id),
                transaction_id=str(tx.id),
                failure_reason=str(exc),
            )
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)

        tx.external_reference = order.order_id
        tx.metadata = _tx_metadata(
            tx.metadata,
            {
                "cashfree_order_id": order.order_id,
                "cf_order_id": order.cf_order_id,
                "payment_session_id": order.payment_session_id,
                "currency": order.order_currency,
                "order_amount": order.order_amount,
                "order_status": order.order_status,
            },
        )
        tx.save(update_fields=["external_reference", "metadata"])
        observe_event(
            "wallet_topup_order_created",
            user_id=str(request.user.id),
            transaction_id=str(tx.id),
            payment_order_id=order.order_id,
            status="pending",
        )

        return Response(
            {
                "transaction_id": str(tx.id),
                "order_id": order.order_id,
                "cf_order_id": order.cf_order_id,
                "payment_session_id": order.payment_session_id,
                "amount": order.order_amount,
                "currency": order.order_currency,
                "name": PlatformSetting.singleton().website_name or "ArenaDinner",
                "description": (
                    f"Wallet top-up (incl. {pricing.fee_percent}% GST/service fee)"
                    if pricing.fee_amount > 0
                    else "Wallet top-up"
                ),
                "prefill": {
                    "name": request.user.display_name or request.user.username,
                    "email": request.user.email,
                    "contact": request.user.phone_number or "",
                },
                "base_amount": pricing.base_amount,
                "fee_percent": float(pricing.fee_percent),
                "fee_amount": pricing.fee_amount,
                "total_amount": pricing.total_amount,
                "promo": _promo_payload(promo_application),
            },
            status=status.HTTP_201_CREATED,
        )


class WalletTopupVerifyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        tx_id = str(request.data.get("transaction_id") or "").strip()
        order_id = str(request.data.get("cashfree_order_id") or "").strip()
        if not tx_id:
            return Response(
                {"detail": "transaction_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        service = get_cashfree_service()
        if not service.is_configured:
            return Response(
                {"detail": "Cashfree is not configured on server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        invoice_number: str | None = None
        detail = "Wallet top-up successful."
        after = int(request.user.wallet_balance or 0)
        tx: Transaction | None = None
        already_verified = False
        with db_transaction.atomic():
            tx = (
                Transaction.objects.select_for_update()
                .filter(
                    id=tx_id,
                    user=request.user,
                    type=Transaction.Type.DEPOSIT,
                )
                .first()
            )
            if tx is None:
                return Response({"detail": "Wallet top-up transaction not found."}, status=status.HTTP_404_NOT_FOUND)

            if tx.status == Transaction.Status.SUCCESS:
                already_verified = True
                detail = "Wallet top-up already verified."
                after = int(User.objects.filter(id=request.user.id).values_list("wallet_balance", flat=True).first() or 0)
            if tx.status == Transaction.Status.FAILED:
                return Response({"detail": "Wallet top-up is marked failed."}, status=status.HTTP_400_BAD_REQUEST)

            if not already_verified:
                metadata = dict(tx.metadata or {})
                expected_order = str(metadata.get("cashfree_order_id") or tx.external_reference or "").strip()
                if not order_id:
                    order_id = expected_order
                if expected_order and expected_order != order_id:
                    return Response({"detail": "Cashfree order id mismatch."}, status=status.HTTP_400_BAD_REQUEST)
                if not order_id:
                    return Response({"detail": "cashfree_order_id is required."}, status=status.HTTP_400_BAD_REQUEST)

                try:
                    payments = service.fetch_payments(order_id)
                except CashfreeServiceError as exc:
                    return Response(
                        {"detail": f"Unable to verify Cashfree payment: {exc}"},
                        status=status.HTTP_502_BAD_GATEWAY,
                    )

                successful = next(
                    (p for p in payments if str(p.get("payment_status") or "").upper() == "SUCCESS"),
                    None,
                )
                if successful is None:
                    return Response({"detail": "Cashfree payment not captured."}, status=status.HTTP_400_BAD_REQUEST)

                paid_amount = float(successful.get("payment_amount") or 0)
                payment_id = str(successful.get("cf_payment_id") or "")
                expected_total = int(metadata.get("total_amount") or tx.amount)

                if int(round(paid_amount)) != int(expected_total):
                    return Response(
                        {"detail": "Paid amount does not match expected payable amount."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                payer = User.objects.select_for_update().get(id=request.user.id)
                before, after = _wallet_credit(payer, amount=tx.amount)

                tx.status = Transaction.Status.SUCCESS
                tx.external_reference = payment_id or order_id
                tx.metadata = _tx_metadata(
                    metadata,
                    {
                        "cashfree_order_id": order_id,
                        "cf_payment_id": payment_id,
                        "wallet_before": before,
                        "wallet_after": after,
                        "base_amount": int(metadata.get("base_amount") or tx.amount),
                        "fee_percent": str(metadata.get("fee_percent") or "18"),
                        "fee_amount": int(metadata.get("fee_amount") or 0),
                        "total_amount": int(metadata.get("total_amount") or tx.amount),
                        "currency": str(metadata.get("currency") or "INR"),
                    },
                )
                tx.save(update_fields=["status", "external_reference", "metadata"])

                promo_application = promo_application_from_metadata(tx.metadata)
                if promo_application.promo is not None:
                    finalize_promo_redemption(
                        application=promo_application,
                        user=payer,
                        transaction=tx,
                        metadata={"purpose": "wallet_topup", "transaction_id": str(tx.id)},
                    )
                    if promo_application.bonus_amount > 0:
                        bonus_paise = promo_application.bonus_amount * 100
                        bonus_before, bonus_after = _wallet_credit(payer, amount=bonus_paise)
                        Transaction.objects.create(
                            user=payer,
                            type=Transaction.Type.PROMO_BONUS,
                            status=Transaction.Status.SUCCESS,
                            amount=bonus_paise,
                            description=f"Promo bonus for {promo_application.code}",
                            external_reference=f"PROMO-{promo_application.code}",
                            metadata={
                                "source_transaction_id": str(tx.id),
                                "promo_code": promo_application.code,
                                "promo_id": str(promo_application.promo.id),
                                "wallet_before": bonus_before,
                                "wallet_after": bonus_after,
                            },
                        )
                        after = bonus_after

        if tx is not None:
            try:
                invoice = generate_and_send_invoice_for_transaction(str(tx.id))
                invoice_number = invoice.invoice_number if invoice else None
            except Exception as exc:  # noqa: BLE001
                logger.exception("Failed to generate/send wallet top-up invoice for %s: %s", tx.id, exc)

        tx_metadata = dict(tx.metadata or {}) if tx is not None else {}
        observe_event(
            "wallet_topup_verified",
            user_id=str(request.user.id),
            transaction_id=str(tx.id) if tx else tx_id,
            payment_order_id=tx_metadata.get("cashfree_order_id"),
            payment_reference=tx.external_reference if tx is not None else None,
            wallet_before=tx_metadata.get("wallet_before"),
            wallet_after=tx_metadata.get("wallet_after"),
            already_verified=already_verified,
            status=str(tx.status) if tx is not None else None,
        )

        return Response(
            {
                "detail": detail,
                "wallet_balance": after,
                "transaction_id": str(tx.id) if tx else tx_id,
                "invoice_number": invoice_number,
                "promo": _promo_payload(promo_application_from_metadata(tx.metadata if tx else {})),
            }
        )


class WalletTopupMarkFailedView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        tx_id = str(request.data.get("transaction_id") or "").strip()
        if not tx_id:
            return Response({"detail": "transaction_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        reason = str(request.data.get("reason") or "Payment cancelled by user").strip()
        with db_transaction.atomic():
            tx = (
                Transaction.objects.select_for_update()
                .filter(
                    id=tx_id,
                    user=request.user,
                    type=Transaction.Type.DEPOSIT,
                    status=Transaction.Status.PENDING,
                )
                .first()
            )
            if tx is None:
                return Response({"ok": True, "updated": False})
            tx.status = Transaction.Status.FAILED
            tx.metadata = _tx_metadata(tx.metadata, {"failure_reason": reason})
            tx.save(update_fields=["status", "metadata"])
            incr_counter("failed_payments_total", 1)
            observe_event(
                "wallet_topup_marked_failed",
                user_id=str(request.user.id),
                transaction_id=str(tx.id),
                payment_order_id=(tx.metadata or {}).get("cashfree_order_id"),
                failure_reason=reason,
            )

        return Response({"ok": True, "updated": True})


class PlayerWithdrawalRequestView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def get(self, request):
        withdrawals = (
            WithdrawalRequest.objects.filter(user=request.user)
            .select_related("processed_by")
            .order_by("-requested_at")[:40]
        )
        snapshot = _withdrawal_usage_snapshot(request.user)
        setting = PlatformSetting.singleton()
        kyc_enabled = bool(setting.kyc_enabled)
        phone_otp_supported = _is_phone_otp_supported()
        withdrawal_otp_verification_enabled = bool(setting.withdrawal_otp_verification_enabled)

        from kyc.models import KYCProfile, PhoneVerification
        try:
            kyc = request.user.kyc_profile
            kyc_status = kyc.status
            kyc_verified = kyc.is_verified
        except KYCProfile.DoesNotExist:
            kyc_status = KYCProfile.Status.NOT_STARTED
            kyc_verified = False

        # Most-recent verified phone session
        phone_verified = PhoneVerification.objects.filter(
            user=request.user, status=PhoneVerification.Status.VERIFIED
        ).order_by("-verified_at").first()

        return Response(
            {
                "withdrawal_limits": _withdrawal_limits_payload(snapshot),
                "withdrawals": WithdrawalRequestSerializer(withdrawals, many=True).data,
                # KYC mode info
                "kyc_mode": "full" if kyc_enabled else "phone_only",
                "kyc_enabled": kyc_enabled,
                "kyc_status": kyc_status,
                "kyc_verified": kyc_verified,
                "kyc_required": kyc_enabled and not kyc_verified,
                "phone_otp_supported": phone_otp_supported,
                "phone_verification_required": (
                    (not kyc_enabled)
                    and phone_otp_supported
                    and withdrawal_otp_verification_enabled
                ),
                "withdrawal_otp_verification_enabled": withdrawal_otp_verification_enabled,
                "phone_verified": phone_verified is not None,
                "phone_verification_session_id": str(phone_verified.id) if phone_verified else None,
                "admin_upi": setting.withdrawal_admin_upi if not kyc_enabled else None,
            }
        )

    def post(self, request):
        allowed, retry_after = hit_rate_limit("withdrawal_request", str(request.user.id))
        if not allowed:
            return reject_response_for_rule("withdrawal_request", retry_after)

        from kyc.models import KYCProfile, PhoneVerification

        setting = PlatformSetting.singleton()
        kyc_enabled = bool(setting.kyc_enabled)
        phone_otp_supported = _is_phone_otp_supported()
        withdrawal_otp_verification_enabled = bool(setting.withdrawal_otp_verification_enabled)

        if kyc_enabled:
            # Full KYC gate — PAN + Aadhaar must be VERIFIED
            try:
                kyc = request.user.kyc_profile
            except KYCProfile.DoesNotExist:
                kyc = None
            if kyc is None or not kyc.is_verified:
                kyc_status = kyc.status if kyc else KYCProfile.Status.NOT_STARTED
                return Response(
                    {
                        "detail": (
                            "KYC verification is required before withdrawing winnings. "
                            "Please complete your PAN + Aadhaar verification."
                        ),
                        "kyc_status": kyc_status,
                        "kyc_required": True,
                        "kyc_mode": "full",
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
        else:
            # KYC-off mode — phone OTP must be verified (session valid from this request)
            pv = None
            if phone_otp_supported and withdrawal_otp_verification_enabled:
                phone_session_id = str(request.data.get("phone_session_id") or "").strip()
                if not phone_session_id:
                    return Response(
                        {
                            "detail": "Phone verification is required before withdrawing. Please verify your phone number first.",
                            "phone_verification_required": True,
                            "phone_otp_supported": True,
                            "kyc_mode": "phone_only",
                        },
                        status=status.HTTP_403_FORBIDDEN,
                    )
                pv = (
                    PhoneVerification.objects.filter(
                        id=phone_session_id,
                        user=request.user,
                        status=PhoneVerification.Status.VERIFIED,
                    )
                    .first()
                )
                if pv is None:
                    return Response(
                        {
                            "detail": "Invalid or unverified phone session. Please complete phone OTP verification first.",
                            "phone_verification_required": True,
                            "phone_otp_supported": True,
                            "kyc_mode": "phone_only",
                        },
                        status=status.HTTP_403_FORBIDDEN,
                    )

        amount_raw = request.data.get("amount")
        try:
            amount = int(amount_raw)
        except (TypeError, ValueError):
            return Response({"detail": "amount must be an integer."}, status=status.HTTP_400_BAD_REQUEST)

        payout_method = str(request.data.get("payout_method") or "").strip().lower()
        # KYC-off mode: only UPI is allowed (admin manual transfer)
        allowed_methods = {"upi", "bank"} if kyc_enabled else {"upi"}
        if payout_method not in allowed_methods:
            return Response(
                {
                    "detail": (
                        "payout_method must be either 'upi' or 'bank'."
                        if kyc_enabled
                        else "Only UPI payout is supported. Please enter your UPI ID."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        payout_details: dict[str, str] = {
            "method": payout_method,
            "kyc_mode": "full" if kyc_enabled else "phone_only",
        }
        if not kyc_enabled:
            # Store the admin UPI so admin knows where player expects the transfer
            admin_upi = setting.withdrawal_admin_upi or ""
            if admin_upi:
                payout_details["admin_upi"] = admin_upi
            # Record the verified phone session
            if pv is not None:
                payout_details["verified_phone"] = f"+91-XXXXXX{pv.phone_number[-4:]}"
            elif not withdrawal_otp_verification_enabled:
                payout_details["phone_verification"] = "disabled_by_admin"
            elif not phone_otp_supported:
                payout_details["phone_verification"] = "skipped_unavailable"

        if payout_method == "upi":
            upi_id = str(request.data.get("upi_id") or "").strip()
            if not upi_id:
                return Response(
                    {"detail": "UPI ID is required when payout method is UPI."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not UPI_REGEX.match(upi_id):
                return Response(
                    {"detail": "Please enter a valid UPI ID (example: name@bank)."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            payout_details.update(
                {
                    "upi_id": upi_id,
                    "upi_id_masked": _mask_upi_id(upi_id),
                }
            )
        else:
            bank_account_name = str(request.data.get("bank_account_name") or "").strip()
            bank_account_number = str(request.data.get("bank_account_number") or "").strip().replace(" ", "")
            bank_ifsc = str(request.data.get("bank_ifsc") or "").strip().upper()

            if not bank_account_name:
                return Response(
                    {"detail": "Account holder name is required for bank withdrawal."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not bank_account_number.isdigit() or not (9 <= len(bank_account_number) <= 18):
                return Response(
                    {"detail": "Enter a valid bank account number (9-18 digits)."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not IFSC_REGEX.match(bank_ifsc):
                return Response(
                    {"detail": "Enter a valid IFSC code."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            payout_details.update(
                {
                    "bank_account_name": bank_account_name,
                    "bank_account_number": bank_account_number,
                    "bank_account_number_masked": _mask_account_number(bank_account_number),
                    "bank_ifsc": bank_ifsc,
                }
            )

        if amount < WITHDRAW_MIN_AMOUNT:
            return Response(
                {"detail": "Minimum withdrawal amount is ₹300."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if amount > WITHDRAW_MAX_AMOUNT:
            return Response(
                {"detail": "Maximum withdrawal per request is ₹10,000."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with db_transaction.atomic():
            player = User.objects.select_for_update().get(id=request.user.id)
            snapshot = _withdrawal_usage_snapshot(player, for_update=True)

            if snapshot["pending_exists"]:
                return Response(
                    {"detail": "You have a pending withdrawal request. Please wait for it to be processed."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if snapshot["attempts_used"] >= WITHDRAW_MAX_DAILY_ATTEMPTS:
                return Response(
                    {"detail": "You have reached the maximum of 3 withdrawals for today."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if amount > snapshot["remaining_amount"]:
                remaining = snapshot["remaining_amount"] / 100
                return Response(
                    {"detail": f"You can only withdraw ₹{remaining:,.2f} more today based on your daily limit."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            available_winnings = int(player.winning_balance or 0)
            if available_winnings < amount:
                available_rupees = available_winnings / 100
                return Response(
                    {"detail": f"Insufficient winning balance. Available: ₹{available_rupees:,.2f}."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            try:
                delta = debit_wallet(player, amount=amount, bucket="winning")
            except WalletError as exc:
                return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

            withdrawal = WithdrawalRequest.objects.create(
                user=player,
                amount=amount,
                status=WithdrawalRequest.Status.PENDING,
                metadata={
                    "winning_before": delta.bucket_before,
                    "winning_after": delta.bucket_after,
                    "wallet_before": delta.total_before,
                    "wallet_after": delta.total_after,
                    "payout_details": payout_details,
                },
            )

            tx = Transaction.objects.create(
                user=player,
                tournament=None,
                type=Transaction.Type.WITHDRAWAL,
                status=Transaction.Status.PENDING,
                amount=amount,
                description="Withdrawal request submitted",
                external_reference=f"WDR-{timezone.now().strftime('%y%m%d%H%M%S')}",
                metadata={
                    "withdrawal_request_id": str(withdrawal.id),
                    "winning_before": delta.bucket_before,
                    "winning_after": delta.bucket_after,
                    "wallet_before": delta.total_before,
                    "wallet_after": delta.total_after,
                    "payout_method": payout_method,
                    "payout_details": payout_details,
                },
            )

            withdrawal.metadata = _tx_metadata(withdrawal.metadata, {"transaction_id": str(tx.id)})
            withdrawal.save(update_fields=["metadata"])

            risk_review = evaluate_withdrawal_risk(
                user=player,
                amount=amount,
                payout_details=payout_details,
                transaction=tx,
                withdrawal=withdrawal,
            )
            withdrawal.metadata = _tx_metadata(
                withdrawal.metadata,
                {
                    "risk_review_id": str(risk_review.id),
                    "risk_level": risk_review.risk_level,
                    "risk_status": risk_review.status,
                    "risk_score": int(risk_review.score or 0),
                },
            )
            withdrawal.save(update_fields=["metadata"])
            tx.metadata = _tx_metadata(
                tx.metadata,
                {
                    "risk_review_id": str(risk_review.id),
                    "risk_level": risk_review.risk_level,
                    "risk_status": risk_review.status,
                    "risk_score": int(risk_review.score or 0),
                },
            )
            tx.save(update_fields=["metadata"])

            WithdrawalAuditLog.objects.create(
                withdrawal=withdrawal,
                actor=player,
                from_status=None,
                to_status=WithdrawalRequest.Status.PENDING,
                note="Withdrawal requested by player.",
            )

            updated_snapshot = _withdrawal_usage_snapshot(player, for_update=True)

        return Response(
            {
                "detail": "Withdrawal request created and sent for admin approval.",
                "withdrawal": WithdrawalRequestSerializer(withdrawal).data,
                "risk_review": _serialize_risk_review(risk_review),
                "wallet_balance": int(player.wallet_balance or 0),
                "winning_balance": int(player.winning_balance or 0),
                "withdrawal_limits": _withdrawal_limits_payload(updated_snapshot),
            },
            status=status.HTTP_201_CREATED,
        )


def _serialize_risk_review(review: PaymentRiskReview | None) -> dict | None:
    if review is None:
        return None
    return {
        "id": str(review.id),
        "risk_type": review.risk_type,
        "risk_level": review.risk_level,
        "status": review.status,
        "score": int(review.score or 0),
        "signals": review.signals or {},
        "review_note": review.review_note,
        "reviewed_by": str(review.reviewed_by_id) if review.reviewed_by_id else None,
        "reviewed_at": review.reviewed_at,
        "created_at": review.created_at,
    }


def _reject_withdrawal_with_refund(
    *,
    withdrawal: WithdrawalRequest,
    player: User,
    admin_user: User,
    reason: str,
) -> tuple[WithdrawalRequest, Transaction | None]:
    tx = (
        Transaction.objects.select_for_update()
        .filter(
            user=player,
            type=Transaction.Type.WITHDRAWAL,
            status=Transaction.Status.PENDING,
            metadata__contains={"withdrawal_request_id": str(withdrawal.id)},
        )
        .order_by("-created_at")
        .first()
    )
    delta = credit_wallet(player, amount=withdrawal.amount, bucket="winning")
    withdrawal.status = WithdrawalRequest.Status.REJECTED
    withdrawal.reason = reason
    withdrawal.processed_by = admin_user
    withdrawal.processed_at = timezone.now()
    withdrawal.save(update_fields=["status", "reason", "processed_by", "processed_at"])

    if tx is not None:
        tx.status = Transaction.Status.FAILED
        tx.metadata = _tx_metadata(
            tx.metadata,
            {
                "admin_processed_by": str(admin_user.id),
                "withdrawal_status": WithdrawalRequest.Status.REJECTED,
                "rejection_reason": reason,
                "winning_refund_before": delta.bucket_before,
                "winning_refund_after": delta.bucket_after,
                "wallet_refund_before": delta.total_before,
                "wallet_refund_after": delta.total_after,
            },
        )
        tx.save(update_fields=["status", "metadata"])

    Notification.objects.create(
        user=player,
        type=Notification.Kind.WARNING,
        category=Notification.Category.WITHDRAWAL_STATUS,
        title="Withdrawal Rejected",
        message=(
            "Your withdrawal request was rejected."
            + (f" Reason: {reason}" if reason else "")
        ),
        action_url="/dashboard/wallet",
    )
    return withdrawal, tx


class AdminWithdrawalListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request):
        status_filter = str(request.query_params.get("status") or "").strip().lower()
        queryset = (
            WithdrawalRequest.objects.select_related("user", "processed_by")
            .order_by("-requested_at")
        )
        if status_filter and status_filter != "all":
            queryset = queryset.filter(status=status_filter)

        withdrawal_ids = list(queryset.values_list("id", flat=True)[:400])
        risk_reviews_by_withdrawal_id = {
            str(item.withdrawal_id): item
            for item in PaymentRiskReview.objects.filter(withdrawal_id__in=withdrawal_ids)
            .select_related("reviewed_by")
            .only(
                "id",
                "withdrawal_id",
                "risk_type",
                "risk_level",
                "status",
                "score",
                "signals",
                "review_note",
                "reviewed_by_id",
                "reviewed_at",
                "created_at",
            )
        }

        summary = {
            "pending": queryset.filter(status=WithdrawalRequest.Status.PENDING).count(),
            "approved": queryset.filter(status=WithdrawalRequest.Status.APPROVED).count(),
            "rejected": queryset.filter(status=WithdrawalRequest.Status.REJECTED).count(),
            "total": queryset.count(),
            "risk_pending_review": PaymentRiskReview.objects.filter(
                withdrawal__status=WithdrawalRequest.Status.PENDING,
                status=PaymentRiskReview.Status.PENDING_REVIEW,
            ).count(),
        }

        return Response(
            {
                "summary": summary,
                "results": [
                    {
                        **WithdrawalRequestSerializer(item).data,
                        "risk_review": _serialize_risk_review(
                            risk_reviews_by_withdrawal_id.get(str(item.id))
                        ),
                        "user": {
                            "id": str(item.user_id),
                            "username": item.user.username,
                            "email": item.user.email,
                        },
                        "processed_by_username": item.processed_by.username if item.processed_by else None,
                    }
                    for item in queryset[:200]
                ],
            }
        )


class AdminWithdrawalActionView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, withdrawal_id):
        action = str(request.data.get("status") or "").strip().lower()
        payout_reference = str(request.data.get("payout_reference") or "").strip()
        reason = str(request.data.get("reason") or "").strip()

        if action not in {"approved", "rejected"}:
            return Response(
                {"detail": "status must be either 'approved' or 'rejected'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with db_transaction.atomic():
            withdrawal = (
                WithdrawalRequest.objects.select_for_update()
                .select_related("user")
                .filter(id=withdrawal_id)
                .first()
            )
            if withdrawal is None:
                return Response({"detail": "Withdrawal request not found."}, status=status.HTTP_404_NOT_FOUND)
            if withdrawal.status != WithdrawalRequest.Status.PENDING:
                return Response(
                    {"detail": "Only pending withdrawal requests can be updated."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            player = User.objects.select_for_update().get(id=withdrawal.user_id)
            risk_review = (
                PaymentRiskReview.objects.select_for_update()
                .filter(withdrawal=withdrawal)
                .first()
            )
            if (
                action == WithdrawalRequest.Status.APPROVED
                and risk_review is not None
                and risk_review.status == PaymentRiskReview.Status.PENDING_REVIEW
            ):
                return Response(
                    {
                        "detail": "Risk review approval is required before payout approval.",
                        "risk_review": _serialize_risk_review(risk_review),
                    },
                    status=status.HTTP_409_CONFLICT,
                )

            tx = (
                Transaction.objects.select_for_update()
                .filter(
                    user=player,
                    type=Transaction.Type.WITHDRAWAL,
                    status=Transaction.Status.PENDING,
                    metadata__contains={"withdrawal_request_id": str(withdrawal.id)},
                )
                .order_by("-created_at")
                .first()
            )

            previous_status = withdrawal.status
            withdrawal.status = action
            withdrawal.reason = reason or None
            withdrawal.processed_by = request.user
            withdrawal.processed_at = timezone.now()
            if payout_reference:
                withdrawal.payout_reference = payout_reference
            withdrawal.save(update_fields=["status", "reason", "processed_by", "processed_at", "payout_reference"])

            if action == WithdrawalRequest.Status.APPROVED:
                transfer_meta: dict[str, object] = {}
                payout_service = get_cashfree_payout_service()
                payout_details = dict((withdrawal.metadata or {}).get("payout_details") or {})
                kyc_mode = str(payout_details.get("kyc_mode") or "").lower()
                should_auto_payout = kyc_mode != "phone_only"
                if payout_service.is_configured and not payout_reference and should_auto_payout:
                    try:
                        method = str(payout_details.get("method") or "").lower()
                        beneficiary_id = f"PLY{str(player.id).replace('-', '')[:30]}"
                        bene_kwargs: dict[str, object] = {
                            "beneficiary_id": beneficiary_id,
                            "beneficiary_name": (payout_details.get("bank_account_name") or player.display_name or player.username or "Player"),
                            "email": player.email or None,
                            "phone": player.phone_number or None,
                        }
                        transfer_mode = "upi"
                        if method == "upi":
                            bene_kwargs["vpa"] = payout_details.get("upi_id") or ""
                            transfer_mode = "upi"
                        elif method == "bank":
                            bene_kwargs["bank_account_number"] = payout_details.get("bank_account_number") or ""
                            bene_kwargs["bank_ifsc"] = payout_details.get("bank_ifsc") or ""
                            transfer_mode = "banktransfer"
                        else:
                            raise CashfreePayoutError("Unknown payout method stored on withdrawal.")

                        payout_service.ensure_beneficiary(**bene_kwargs)
                        transfer_id = f"WDR{str(withdrawal.id).replace('-', '')[:32]}"
                        transfer = payout_service.initiate_transfer(
                            transfer_id=transfer_id,
                            amount_rupees=float(withdrawal.amount) / 100,
                            beneficiary_id=beneficiary_id,
                            transfer_mode=transfer_mode,
                            remarks=f"ArenaDinner withdrawal {withdrawal.id}",
                        )
                        transfer_meta = {
                            "cashfree_transfer_id": transfer.transfer_id,
                            "cashfree_cf_transfer_id": transfer.cf_transfer_id,
                            "cashfree_transfer_status": transfer.status,
                            "cashfree_transfer_mode": transfer_mode,
                        }
                        if transfer.transfer_utr:
                            transfer_meta["cashfree_transfer_utr"] = transfer.transfer_utr
                            payout_reference = transfer.transfer_utr
                        else:
                            payout_reference = transfer.transfer_id
                    except CashfreePayoutError as exc:
                        # Refund immediately and mark as rejected since payout could not be initiated.
                        try:
                            credit_wallet(player, amount=withdrawal.amount, bucket="winning")
                        except WalletError:
                            pass
                        withdrawal.status = WithdrawalRequest.Status.REJECTED
                        withdrawal.reason = f"Cashfree payout failed: {exc}"
                        withdrawal.metadata = _tx_metadata(
                            withdrawal.metadata,
                            {"cashfree_payout_error": str(exc)},
                        )
                        withdrawal.save(update_fields=["status", "reason", "metadata"])
                        if tx is not None:
                            tx.status = Transaction.Status.FAILED
                            tx.metadata = _tx_metadata(
                                tx.metadata,
                                {"failure_reason": f"Cashfree payout failed: {exc}"},
                            )
                            tx.save(update_fields=["status", "metadata"])
                        return Response(
                            {"detail": f"Cashfree payout failed: {exc}"},
                            status=status.HTTP_502_BAD_GATEWAY,
                        )

                withdrawal.payout_reference = payout_reference or withdrawal.payout_reference
                if transfer_meta:
                    withdrawal.metadata = _tx_metadata(withdrawal.metadata, transfer_meta)
                withdrawal.save(update_fields=["payout_reference", "metadata"])

                if tx is not None:
                    tx.external_reference = payout_reference or tx.external_reference
                    tx.metadata = _tx_metadata(
                        tx.metadata,
                        {
                            "admin_processed_by": str(request.user.id),
                            "withdrawal_status": WithdrawalRequest.Status.APPROVED,
                            **transfer_meta,
                        },
                    )
                    # Keep tx PENDING until payout webhook confirms settlement, unless manual (no payout service) — then SUCCESS.
                    if not transfer_meta:
                        tx.status = Transaction.Status.SUCCESS
                        tx.save(update_fields=["status", "external_reference", "metadata"])
                    else:
                        tx.save(update_fields=["external_reference", "metadata"])
                Notification.objects.create(
                    user=player,
                    type=Notification.Kind.SUCCESS,
                    category=Notification.Category.WITHDRAWAL_STATUS,
                    title="Withdrawal Approved",
                    message=f"Your withdrawal request of ₹{withdrawal.amount / 100:.2f} has been approved.",
                    action_url="/dashboard/wallet",
                )
                if risk_review is not None and risk_review.status in {
                    PaymentRiskReview.Status.AUTO_CLEARED,
                    PaymentRiskReview.Status.APPROVED,
                }:
                    risk_review.review_note = risk_review.review_note or "Approved and released for payout."
                    if risk_review.status == PaymentRiskReview.Status.AUTO_CLEARED:
                        risk_review.reviewed_by = request.user
                        risk_review.reviewed_at = timezone.now()
                    risk_review.save(update_fields=["review_note", "reviewed_by", "reviewed_at", "updated_at"])
            else:
                rejection_reason = reason or "Rejected by admin review."
                try:
                    _, tx = _reject_withdrawal_with_refund(
                        withdrawal=withdrawal,
                        player=player,
                        admin_user=request.user,
                        reason=rejection_reason,
                    )
                except WalletError as exc:
                    return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
                if risk_review is not None:
                    risk_review.status = PaymentRiskReview.Status.REJECTED
                    risk_review.review_note = rejection_reason
                    risk_review.reviewed_by = request.user
                    risk_review.reviewed_at = timezone.now()
                    risk_review.save(
                        update_fields=["status", "review_note", "reviewed_by", "reviewed_at", "updated_at"]
                    )

            WithdrawalAuditLog.objects.create(
                withdrawal=withdrawal,
                actor=request.user,
                from_status=previous_status,
                to_status=withdrawal.status,
                note=reason or None,
            )

        return Response(
            {
                "detail": f"Withdrawal {withdrawal.status}.",
                "withdrawal": WithdrawalRequestSerializer(withdrawal).data,
            }
        )


class AdminPaymentRiskQueueView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request):
        status_filter = str(request.query_params.get("status") or PaymentRiskReview.Status.PENDING_REVIEW).strip().lower()
        risk_type_filter = str(request.query_params.get("risk_type") or "").strip().lower()
        queryset = PaymentRiskReview.objects.select_related(
            "user",
            "reviewed_by",
            "transaction",
            "withdrawal",
        ).order_by("-created_at")
        if status_filter and status_filter != "all":
            queryset = queryset.filter(status=status_filter)
        if risk_type_filter and risk_type_filter != "all":
            queryset = queryset.filter(risk_type=risk_type_filter)

        summary = {
            "pending_review": PaymentRiskReview.objects.filter(status=PaymentRiskReview.Status.PENDING_REVIEW).count(),
            "approved": PaymentRiskReview.objects.filter(status=PaymentRiskReview.Status.APPROVED).count(),
            "rejected": PaymentRiskReview.objects.filter(status=PaymentRiskReview.Status.REJECTED).count(),
            "auto_cleared": PaymentRiskReview.objects.filter(status=PaymentRiskReview.Status.AUTO_CLEARED).count(),
            "total": PaymentRiskReview.objects.count(),
        }
        return Response(
            {
                "summary": summary,
                "results": [
                    {
                        **_serialize_risk_review(item),
                        "user": {
                            "id": str(item.user_id),
                            "username": item.user.username,
                            "email": item.user.email,
                        },
                        "transaction_id": str(item.transaction_id) if item.transaction_id else None,
                        "withdrawal_id": str(item.withdrawal_id) if item.withdrawal_id else None,
                        "reviewed_by_username": item.reviewed_by.username if item.reviewed_by else None,
                    }
                    for item in queryset[:300]
                ],
            }
        )


class AdminPaymentRiskDecisionView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, risk_review_id):
        decision = str(request.data.get("decision") or "").strip().lower()
        note = str(request.data.get("note") or "").strip()
        if decision not in {"approved", "rejected"}:
            return Response({"detail": "decision must be 'approved' or 'rejected'."}, status=status.HTTP_400_BAD_REQUEST)

        with db_transaction.atomic():
            review = (
                PaymentRiskReview.objects.select_for_update()
                .select_related("user", "withdrawal")
                .filter(id=risk_review_id)
                .first()
            )
            if review is None:
                return Response({"detail": "Risk review not found."}, status=status.HTTP_404_NOT_FOUND)

            if review.status == PaymentRiskReview.Status.AUTO_CLEARED:
                return Response(
                    {"detail": "This risk item was auto-cleared and does not need manual decision."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            review.status = (
                PaymentRiskReview.Status.APPROVED
                if decision == "approved"
                else PaymentRiskReview.Status.REJECTED
            )
            review.review_note = note or review.review_note
            review.reviewed_by = request.user
            review.reviewed_at = timezone.now()
            review.save(update_fields=["status", "review_note", "reviewed_by", "reviewed_at", "updated_at"])

            if (
                decision == "rejected"
                and review.risk_type == PaymentRiskReview.RiskType.WITHDRAWAL
                and review.withdrawal is not None
                and review.withdrawal.status == WithdrawalRequest.Status.PENDING
            ):
                player = User.objects.select_for_update().get(id=review.withdrawal.user_id)
                try:
                    _reject_withdrawal_with_refund(
                        withdrawal=review.withdrawal,
                        player=player,
                        admin_user=request.user,
                        reason=note or "Rejected by risk review.",
                    )
                except WalletError as exc:
                    return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
                WithdrawalAuditLog.objects.create(
                    withdrawal=review.withdrawal,
                    actor=request.user,
                    from_status=WithdrawalRequest.Status.PENDING,
                    to_status=WithdrawalRequest.Status.REJECTED,
                    note=note or "Rejected by risk review.",
                )

        return Response({"detail": f"Risk review {review.status}.", "risk_review": _serialize_risk_review(review)})


class OrganizerPayoutInitiateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsOrganizerOrAdminRole]

    def post(self, request):
        tournament_id = str(request.data.get("tournament_id", "")).strip()
        team_id = str(request.data.get("team_id", "")).strip()
        upi_id = str(request.data.get("upi_id", "")).strip()
        amount_raw = request.data.get("amount")

        if not tournament_id or not team_id:
            return Response(
                {"detail": "tournament_id and team_id are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        tournament_qs = Tournament.objects.filter(id=tournament_id).select_related("organizer")
        if request.user.role == User.Role.ORGANIZER:
            tournament_qs = tournament_qs.filter(organizer=request.user)
        tournament = tournament_qs.first()
        if tournament is None:
            return Response(
                {"detail": "Tournament not found or access denied."},
                status=status.HTTP_404_NOT_FOUND,
            )

        team = Team.objects.filter(id=team_id).select_related("captain").first()
        if team is None or not Registration.objects.filter(tournament=tournament, team=team).exists():
            return Response(
                {"detail": "Team is not registered in this tournament."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        default_amount = tournament.prize_pool
        try:
            amount = int(amount_raw) if amount_raw is not None else default_amount
        except (TypeError, ValueError):
            return Response({"detail": "amount must be an integer."}, status=status.HTTP_400_BAD_REQUEST)
        if amount <= 0:
            return Response({"detail": "amount must be greater than 0."}, status=status.HTTP_400_BAD_REQUEST)

        with db_transaction.atomic():
            organizer = User.objects.select_for_update().get(id=tournament.organizer_id)
            organizer_available = int(organizer.deposit_balance or 0)
            if organizer_available < amount:
                send_low_balance_alert_email(
                    organizer=organizer,
                    required_amount=amount,
                    current_balance=organizer_available,
                )
                return Response(
                    {
                        "detail": "Organizer balance is insufficient for this payout. Low-balance alert email sent."
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            before, after = _wallet_debit(organizer, amount=amount)
            organizer_ledger = Transaction.objects.create(
                user=organizer,
                tournament=tournament,
                type=Transaction.Type.WALLET_DEBIT,
                status=Transaction.Status.SUCCESS,
                amount=amount,
                description=f"Wallet debit reserved for payout: {tournament.title}",
                external_reference=f"PAYOUT-RESERVE-{timezone.now().strftime('%y%m%d%H%M%S')}",
                metadata={
                    "team_id": str(team.id),
                    "initiated_by": str(request.user.id),
                    "wallet_before": before,
                    "wallet_after": after,
                },
            )

            transaction = Transaction.objects.create(
                user=team.captain,
                tournament=tournament,
                type=Transaction.Type.PRIZE_PAYOUT,
                status=Transaction.Status.PENDING,
                amount=amount,
                description=f"Prize payout initiated for {tournament.title}",
                external_reference=f"PAYOUT-{timezone.now().strftime('%y%m%d%H%M%S')}",
                metadata={
                    "team_id": str(team.id),
                    "upi_id": upi_id or None,
                    "initiated_by": str(request.user.id),
                    "organizer_ledger_transaction_id": str(organizer_ledger.id),
                },
            )
            risk_review = evaluate_prize_payout_risk(
                organizer=organizer,
                winner=team.captain,
                amount=amount,
                transaction=transaction,
            )
            transaction.metadata = _tx_metadata(
                transaction.metadata,
                {
                    "risk_review_id": str(risk_review.id),
                    "risk_level": risk_review.risk_level,
                    "risk_status": risk_review.status,
                    "risk_score": int(risk_review.score or 0),
                },
            )
            transaction.save(update_fields=["metadata"])

        send_payout_initiated_email(
            user=team.captain,
            tournament=tournament,
            amount=amount,
            upi_id=upi_id or None,
            transaction_id=str(transaction.id),
        )

        return Response(
            {
                "detail": "Prize payout initiated.",
                "transaction_id": str(transaction.id),
                "organizer_ledger_transaction_id": str(organizer_ledger.id),
                "status": transaction.status,
                "risk_review": _serialize_risk_review(risk_review),
            },
            status=status.HTTP_201_CREATED,
        )


class OrganizerPayoutStatusUpdateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsOrganizerOrAdminRole]

    def post(self, request, transaction_id):
        transaction = (
            Transaction.objects.filter(
                id=transaction_id,
                type=Transaction.Type.PRIZE_PAYOUT,
            )
            .select_related("user", "tournament__organizer")
            .first()
        )
        if transaction is None:
            return Response({"detail": "Payout transaction not found."}, status=status.HTTP_404_NOT_FOUND)

        tournament = transaction.tournament
        if tournament is None:
            return Response({"detail": "Linked tournament not found."}, status=status.HTTP_400_BAD_REQUEST)

        if request.user.role == User.Role.ORGANIZER and tournament.organizer_id != request.user.id:
            return Response({"detail": "Access denied."}, status=status.HTTP_403_FORBIDDEN)

        next_status = str(request.data.get("status", "")).strip().lower()
        transfer_reference = str(request.data.get("transfer_reference", "")).strip()
        reason = str(request.data.get("reason", "")).strip()

        if next_status not in {Transaction.Status.SUCCESS, Transaction.Status.FAILED}:
            return Response(
                {"detail": "status must be either 'success' or 'failed'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if transaction.status != Transaction.Status.PENDING:
            return Response(
                {"detail": "Only pending payouts can be updated."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with db_transaction.atomic():
            payout_tx = (
                Transaction.objects.select_for_update()
                .select_related("user", "tournament__organizer")
                .get(id=transaction.id)
            )
            risk_review = (
                PaymentRiskReview.objects.select_for_update()
                .filter(transaction=payout_tx, risk_type=PaymentRiskReview.RiskType.PRIZE_PAYOUT)
                .first()
            )
            if (
                next_status == Transaction.Status.SUCCESS
                and risk_review is not None
                and risk_review.status == PaymentRiskReview.Status.PENDING_REVIEW
            ):
                return Response(
                    {
                        "detail": "Payout is blocked until risk review is approved.",
                        "risk_review": _serialize_risk_review(risk_review),
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            winner = User.objects.select_for_update().get(id=payout_tx.user_id)
            organizer = User.objects.select_for_update().get(id=tournament.organizer_id)

            payout_tx.status = next_status
            if transfer_reference:
                payout_tx.external_reference = transfer_reference
            if reason:
                payout_tx.description = f"{payout_tx.description} ({reason})"

            if next_status == Transaction.Status.SUCCESS:
                before, after = _wallet_credit(winner, amount=payout_tx.amount, bucket="winning")
                payout_tx.metadata = _tx_metadata(
                    payout_tx.metadata,
                    {
                        "winner_wallet_before": before,
                        "winner_wallet_after": after,
                    },
                )
                payout_tx.save(update_fields=["status", "external_reference", "description", "metadata"])
                if risk_review is not None and risk_review.status in {
                    PaymentRiskReview.Status.AUTO_CLEARED,
                    PaymentRiskReview.Status.APPROVED,
                }:
                    risk_review.review_note = risk_review.review_note or "Payout settled successfully."
                    if risk_review.status == PaymentRiskReview.Status.AUTO_CLEARED:
                        risk_review.reviewed_by = request.user
                        risk_review.reviewed_at = timezone.now()
                    risk_review.save(update_fields=["review_note", "reviewed_by", "reviewed_at", "updated_at"])
            else:
                before, after = _wallet_credit(organizer, amount=payout_tx.amount)
                Transaction.objects.create(
                    user=organizer,
                    tournament=tournament,
                    type=Transaction.Type.DEPOSIT,
                    status=Transaction.Status.SUCCESS,
                    amount=payout_tx.amount,
                    description=f"Payout reversal credited back: {tournament.title}",
                    external_reference=payout_tx.external_reference,
                    metadata={
                        "source": "payout_reversal",
                        "payout_transaction_id": str(payout_tx.id),
                        "wallet_before": before,
                        "wallet_after": after,
                    },
                )
                payout_tx.metadata = _tx_metadata(
                    payout_tx.metadata,
                    {"failure_reason": reason or "Bank/UPI failure"},
                )
                payout_tx.save(update_fields=["status", "external_reference", "description", "metadata"])
                if risk_review is not None:
                    risk_review.status = PaymentRiskReview.Status.REJECTED
                    risk_review.review_note = reason or "Payout failed after initiation."
                    risk_review.reviewed_by = request.user
                    risk_review.reviewed_at = timezone.now()
                    risk_review.save(
                        update_fields=["status", "review_note", "reviewed_by", "reviewed_at", "updated_at"]
                    )

        if next_status == Transaction.Status.SUCCESS:
            send_payout_success_email(
                user=transaction.user,
                tournament=tournament,
                amount=transaction.amount,
                transaction_id=str(transaction.id),
                transfer_reference=transfer_reference or transaction.external_reference,
            )
            return Response({"detail": "Payout marked successful.", "status": next_status})

        send_payout_failed_email(
            user=transaction.user,
            tournament=tournament,
            amount=transaction.amount,
            transaction_id=str(transaction.id),
            reason=reason or "Bank/UPI failure",
        )
        return Response({"detail": "Payout marked failed.", "status": next_status})


class OrganizerDashboardView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsOrganizerOrAdminRole]

    def get(self, request):
        user = request.user
        owned_tenants_qs = Tenant.objects.filter(owner=user).prefetch_related("tournaments").order_by("name")
        selected_tenant_id = request.query_params.get("tenant")
        active_tenant = None

        if selected_tenant_id:
            active_tenant = owned_tenants_qs.filter(id=selected_tenant_id).first()
            if active_tenant is None:
                return Response(
                    {"detail": "Tenant not found for this organizer."},
                    status=status.HTTP_404_NOT_FOUND,
                )
        elif owned_tenants_qs.exists():
            active_tenant = owned_tenants_qs.first()

        if selected_tenant_id:
            tournaments_qs = Tournament.objects.filter(organizer=user, tenant=active_tenant)
            agg = tournaments_qs.aggregate(
                entries_collected=Sum(
                    ExpressionWrapper(
                        F("filled_slots") * F("entry_fee"),
                        output_field=FloatField(),
                    )
                ),
                prizes_distributed=Sum(
                    "prize_pool",
                    filter=Q(status=Tournament.Status.COMPLETED),
                ),
                active_count=Count(
                    "id",
                    filter=Q(status__in=[Tournament.Status.OPEN, Tournament.Status.ONGOING]),
                ),
            )
            stats_payload = {
                "total_entries_collected": int(agg["entries_collected"] or 0),
                "prizes_distributed": int(agg["prizes_distributed"] or 0),
                "active_tournaments": int(agg["active_count"] or 0),
            }
            stats_payload["net_revenue"] = stats_payload["total_entries_collected"] - stats_payload["prizes_distributed"]

            recent_regs = (
                Registration.objects.filter(tournament__organizer=user, tournament__tenant=active_tenant)
                .select_related("team", "tournament")
                .order_by("-registered_at")[:5]
            )
            recent_registrations = [
                {
                    "team": reg.team.name,
                    "tournament": reg.tournament.title,
                    "time": reg.registered_at,
                }
                for reg in recent_regs
            ]
            tournaments_payload = TournamentSerializer(tournaments_qs[:10], many=True).data
        else:
            snapshot_payload = get_organizer_dashboard_snapshot_response(user.id)
            stats_payload = snapshot_payload["stats"]
            recent_registrations = snapshot_payload["recent_registrations"]
            tournaments_payload = snapshot_payload["tournaments"]

        return Response(
            {
                "stats": stats_payload,
                "tenant_context": {
                    "active_tenant": OrganizerTenantSerializer(active_tenant).data if active_tenant else None,
                    "tenants": OrganizerTenantSerializer(owned_tenants_qs, many=True).data,
                },
                "tournaments": tournaments_payload,
                "recent_registrations": recent_registrations,
            }
        )


class OrganizerFinanceView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsOrganizerOrAdminRole]

    def get(self, request):
        organizer = request.user
        organizer_id = request.query_params.get("organizer_id")
        if request.user.role == User.Role.ADMIN and organizer_id:
            organizer = User.objects.filter(id=organizer_id, role=User.Role.ORGANIZER).first() or request.user

        participant_payments_qs = (
            Transaction.objects.filter(
                type=Transaction.Type.ENTRY_FEE,
                tournament__organizer=organizer,
            )
            .select_related("user", "tournament")
            .order_by("-created_at")
        )
        payout_qs = (
            Transaction.objects.filter(
                type=Transaction.Type.PRIZE_PAYOUT,
                tournament__organizer=organizer,
            )
            .select_related("user", "tournament")
            .order_by("-created_at")
        )
        wallet_qs = (
            Transaction.objects.filter(user=organizer)
            .select_related("tournament")
            .order_by("-created_at")
        )

        settled_collections = Transaction.objects.filter(
            type=Transaction.Type.TOURNAMENT_COLLECTION,
            tournament__organizer=organizer,
            status=Transaction.Status.SUCCESS,
        )
        settled_wallet = wallet_qs.filter(status=Transaction.Status.SUCCESS)
        settled_payout = payout_qs.filter(status=Transaction.Status.SUCCESS)

        summary = {
            "wallet_balance": int(organizer.wallet_balance or 0),
            "deposit_balance": int(organizer.deposit_balance or 0),
            "winning_balance": int(organizer.winning_balance or 0),
            "participant_collections": int(
                settled_collections.aggregate(total=Sum("amount")).get("total") or 0
            ),
            "wallet_topups": int(
                settled_wallet.filter(type=Transaction.Type.DEPOSIT)
                .exclude(metadata__source="payout_reversal")
                .aggregate(total=Sum("amount"))
                .get("total")
                or 0
            ),
            "wallet_debits": int(
                settled_wallet.filter(type=Transaction.Type.WALLET_DEBIT)
                .aggregate(total=Sum("amount"))
                .get("total")
                or 0
            ),
            "payouts_successful": int(
                settled_payout.aggregate(total=Sum("amount")).get("total") or 0
            ),
            "payouts_pending": int(
                payout_qs.filter(status=Transaction.Status.PENDING)
                .aggregate(total=Sum("amount"))
                .get("total")
                or 0
            ),
            "refunds_issued": int(
                Transaction.objects.filter(
                    tournament__organizer=organizer,
                    type=Transaction.Type.REFUND,
                    status=Transaction.Status.SUCCESS,
                )
                .aggregate(total=Sum("amount"))
                .get("total")
                or 0
            ),
        }

        return Response(
            {
                "summary": summary,
                "participant_payments": [
                    {
                        "id": str(tx.id),
                        "status": tx.status,
                        "amount": tx.amount,
                        "description": tx.description,
                        "external_reference": tx.external_reference,
                        "payment_method": str((tx.metadata or {}).get("payment_method") or "unknown"),
                        "created_at": tx.created_at,
                        "player": {
                            "id": str(tx.user_id),
                            "username": tx.user.username,
                            "email": tx.user.email,
                        },
                        "tournament": (
                            {
                                "id": str(tx.tournament_id),
                                "title": tx.tournament.title,
                            }
                            if tx.tournament
                            else None
                        ),
                    }
                    for tx in participant_payments_qs[:200]
                ],
                "payouts": [
                    {
                        "id": str(tx.id),
                        "status": tx.status,
                        "amount": tx.amount,
                        "description": tx.description,
                        "external_reference": tx.external_reference,
                        "created_at": tx.created_at,
                        "winner": {
                            "id": str(tx.user_id),
                            "username": tx.user.username,
                            "email": tx.user.email,
                        },
                        "tournament": (
                            {
                                "id": str(tx.tournament_id),
                                "title": tx.tournament.title,
                            }
                            if tx.tournament
                            else None
                        ),
                    }
                    for tx in payout_qs[:150]
                ],
                "wallet_transactions": [
                    {
                        "id": str(tx.id),
                        "type": tx.type,
                        "status": tx.status,
                        "amount": tx.amount,
                        "description": tx.description,
                        "external_reference": tx.external_reference,
                        "metadata": tx.metadata or {},
                        "created_at": tx.created_at,
                        "tournament": (
                            {
                                "id": str(tx.tournament_id),
                                "title": tx.tournament.title,
                            }
                            if tx.tournament
                            else None
                        ),
                    }
                    for tx in wallet_qs[:200]
                ],
            }
        )


class AdminDashboardView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, _request):
        from accounts.models import User

        total_users = User.objects.count()
        active_tournaments = Tournament.objects.filter(
            status__in=[Tournament.Status.OPEN, Tournament.Status.ONGOING]
        ).count()
        verified_organizers = Tenant.objects.filter(is_verified=True).count()
        platform_revenue = (
            Transaction.objects.filter(
                type__in=[Transaction.Type.ENTRY_FEE, Transaction.Type.DEPOSIT],
                status=Transaction.Status.SUCCESS,
            )
            .aggregate(total=Sum("amount"))
            .get("total")
            or 0
        )

        # Single annotated query — replaces N+1 per-tenant revenue loop
        tenant_rows = (
            Tenant.objects.annotate(
                tournament_count=Count("tournaments", distinct=True),
                revenue=Sum(
                    ExpressionWrapper(
                        F("tournaments__entry_fee") * F("tournaments__filled_slots"),
                        output_field=FloatField(),
                    )
                ),
            )[:10]
        )
        tenants = [
            {
                "id": str(t.id),
                "name": t.name,
                "slug": t.slug,
                "tournaments": t.tournament_count,
                "revenue": int(t.revenue or 0),
                "verified": t.is_verified,
            }
            for t in tenant_rows
        ]

        return Response(
            {
                "platform_stats": {
                    "total_users": total_users,
                    "active_tournaments": active_tournaments,
                    "verified_organizers": verified_organizers,
                    "platform_revenue": platform_revenue,
                },
                "tournaments": TournamentSerializer(
                    Tournament.objects.select_related("organizer", "tenant")[:20], many=True
                ).data,
                "tenants": tenants,
                "pending_actions": [],
                "system_status": [
                    {"label": "Auth Service", "status": "operational"},
                    {"label": "Database", "status": "operational"},
                    {"label": "API", "status": "operational"},
                ],
            }
        )


class AdminOrganizerOptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "username", "email"]


class AdminTenantSerializer(serializers.ModelSerializer):
    owner_id = serializers.UUIDField(source="owner.id", read_only=True)
    owner_username = serializers.CharField(source="owner.username", read_only=True)
    owner_email = serializers.EmailField(source="owner.email", read_only=True)
    tournaments = serializers.SerializerMethodField()
    revenue = serializers.SerializerMethodField()
    verified = serializers.BooleanField(source="is_verified", read_only=True)

    class Meta:
        model = Tenant
        fields = [
            "id",
            "owner_id",
            "owner_username",
            "owner_email",
            "name",
            "slug",
            "logo_url",
            "banner_url",
            "primary_color",
            "description",
            "verified",
            "tournaments",
            "revenue",
            "created_at",
        ]

    def get_tournaments(self, obj: Tenant) -> int:
        return obj.tournaments.count()

    def get_revenue(self, obj: Tenant) -> int:
        revenue = 0
        for tournament in obj.tournaments.all():
            revenue += tournament.entry_fee * tournament.filled_slots
        return revenue


class AdminTenantCreateSerializer(serializers.Serializer):
    owner_id = serializers.UUIDField()
    name = serializers.CharField(max_length=150)
    slug = serializers.CharField(max_length=160, required=False, allow_blank=True)
    logo_url = serializers.URLField(required=False, allow_blank=True, allow_null=True)
    banner_url = serializers.URLField(required=False, allow_blank=True, allow_null=True)
    primary_color = serializers.CharField(max_length=16, required=False, default="#f59e0b")
    description = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    is_verified = serializers.BooleanField(required=False, default=False)

    def validate_owner_id(self, value):
        owner = User.objects.filter(id=value, role=User.Role.ORGANIZER).first()
        if owner is None:
            raise serializers.ValidationError("Owner must be a valid organizer account.")
        return value

    def validate_slug(self, value):
        if not value:
            return value
        normalized = slugify(value)
        if not normalized:
            raise serializers.ValidationError("Slug must contain letters or numbers.")
        return normalized

    def create(self, validated_data):
        owner = User.objects.get(id=validated_data["owner_id"])
        name = validated_data["name"].strip()
        slug = validated_data.get("slug") or slugify(name)
        if not slug:
            raise serializers.ValidationError({"slug": "Slug could not be derived. Add a valid slug."})

        try:
            return Tenant.objects.create(
                owner=owner,
                name=name,
                slug=slug,
                logo_url=validated_data.get("logo_url") or None,
                banner_url=validated_data.get("banner_url") or None,
                primary_color=validated_data.get("primary_color") or "#f59e0b",
                description=validated_data.get("description") or None,
                is_verified=validated_data.get("is_verified", False),
            )
        except IntegrityError as exc:
            raise serializers.ValidationError({"slug": "A tenant with this slug already exists."}) from exc


class AdminTenantListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, _request):
        queryset = Tenant.objects.select_related("owner").prefetch_related("tournaments").order_by("-created_at")
        return Response({"results": AdminTenantSerializer(queryset, many=True).data})

    def post(self, request):
        serializer = AdminTenantCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        tenant = serializer.save()
        return Response(AdminTenantSerializer(tenant).data, status=status.HTTP_201_CREATED)


class AdminOrganizerListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, _request):
        organizers = User.objects.filter(role=User.Role.ORGANIZER).order_by("username")
        return Response({"results": AdminOrganizerOptionSerializer(organizers, many=True).data})


class AdminUserSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()
    phone_verified = serializers.SerializerMethodField()
    kyc_status = serializers.SerializerMethodField()
    kyc_verified = serializers.SerializerMethodField()
    pending_captaincy_request = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            "id",
            "full_name",
            "display_name",
            "username",
            "email",
            "phone_number",
            "role",
            "winning_balance",
            "wallet_balance",
            "is_email_verified",
            "phone_verified",
            "kyc_status",
            "kyc_verified",
            "is_active",
            "pending_captaincy_request",
            "created_at",
        ]

    def get_full_name(self, obj: User) -> str:
        return obj.full_name or obj.display_name or obj.username

    def get_phone_verified(self, obj: User) -> bool:
        annotated = getattr(obj, "has_verified_phone", None)
        if annotated is not None:
            return bool(annotated)
        from kyc.models import PhoneVerification

        return PhoneVerification.objects.filter(
            user=obj,
            status=PhoneVerification.Status.VERIFIED,
        ).exists()

    def get_kyc_status(self, obj: User) -> str:
        annotated = getattr(obj, "annotated_kyc_status", None)
        if annotated:
            return str(annotated)
        from kyc.models import KYCProfile

        kyc = KYCProfile.objects.filter(user=obj).only("status").first()
        return kyc.status if kyc else KYCProfile.Status.NOT_STARTED

    def get_kyc_verified(self, obj: User) -> bool:
        annotated = getattr(obj, "has_verified_kyc", None)
        if annotated is not None:
            return bool(annotated)
        from kyc.models import KYCProfile

        return KYCProfile.objects.filter(
            user=obj,
            status=KYCProfile.Status.VERIFIED,
        ).exists()

    def get_pending_captaincy_request(self, obj: User) -> bool:
        annotated_value = getattr(obj, "has_pending_captaincy_request", None)
        if annotated_value is not None:
            return bool(annotated_value)
        return CaptaincyRequest.objects.filter(
            user=obj,
            status=CaptaincyRequest.Status.PENDING,
        ).exists()


class AdminUserCreateSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    role = serializers.ChoiceField(
        choices=[User.Role.PLAYER, User.Role.CAPTAIN, User.Role.ORGANIZER, User.Role.ADMIN],
        default=User.Role.PLAYER,
    )

    class Meta:
        model = User
        fields = [
            "username",
            "email",
            "password",
            "role",
            "full_name",
            "display_name",
            "phone_number",
            "dob",
            "gender",
            "is_active",
            "is_email_verified",
        ]

    def create(self, validated_data):
        password = validated_data.pop("password")
        is_email_verified = bool(validated_data.get("is_email_verified"))
        user = User.objects.create_user(password=password, **validated_data)
        if is_email_verified and user.email_verified_at is None:
            user.email_verified_at = timezone.now()
            user.save(update_fields=["email_verified_at", "updated_at"])
        return user


class AdminUserUpdateSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8, required=False, allow_blank=True)
    role = serializers.ChoiceField(
        choices=[User.Role.PLAYER, User.Role.CAPTAIN, User.Role.ORGANIZER, User.Role.ADMIN],
        required=False,
    )

    class Meta:
        model = User
        fields = [
            "username",
            "email",
            "password",
            "role",
            "full_name",
            "display_name",
            "phone_number",
            "dob",
            "gender",
            "is_active",
            "is_email_verified",
        ]

    def update(self, instance, validated_data):
        password = validated_data.pop("password", None)
        for field, value in validated_data.items():
            setattr(instance, field, value)

        if "is_email_verified" in validated_data:
            if instance.is_email_verified and instance.email_verified_at is None:
                instance.email_verified_at = timezone.now()
            if not instance.is_email_verified:
                instance.email_verified_at = None

        if password:
            instance.set_password(password)

        instance.save()
        return instance


class AdminUserDeactivateSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=True)


class AdminFinanceTransactionSerializer(serializers.ModelSerializer):
    user_id = serializers.UUIDField(source="user.id", read_only=True)
    user_username = serializers.CharField(source="user.username", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)
    tournament_id = serializers.UUIDField(source="tournament.id", read_only=True, allow_null=True)
    tournament_title = serializers.CharField(source="tournament.title", read_only=True, allow_null=True)
    metadata = serializers.JSONField(read_only=True)
    invoice_number = serializers.SerializerMethodField()
    promo_code = serializers.SerializerMethodField()

    class Meta:
        model = Transaction
        fields = [
            "id",
            "type",
            "status",
            "amount",
            "description",
            "external_reference",
            "created_at",
            "metadata",
            "invoice_number",
            "promo_code",
            "user_id",
            "user_username",
            "user_email",
            "tournament_id",
            "tournament_title",
        ]

    def get_invoice_number(self, obj):
        invoice = getattr(obj, "invoice", None)
        return invoice.invoice_number if invoice else None

    def get_promo_code(self, obj):
        metadata = obj.metadata or {}
        return metadata.get("promo_code")


class AdminPromoCodeSerializer(serializers.ModelSerializer):
    created_by_username = serializers.CharField(source="created_by.username", read_only=True, allow_null=True)
    redemption_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = PromoCode
        fields = [
            "id",
            "code",
            "title",
            "campaign_type",
            "discount_type",
            "discount_value",
            "max_discount_amount",
            "min_order_amount",
            "bonus_amount",
            "total_usage_limit",
            "per_user_limit",
            "starts_at",
            "ends_at",
            "is_active",
            "created_by_username",
            "redemption_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_by_username", "redemption_count", "created_at", "updated_at"]

    def validate_code(self, value):
        code = str(value or "").strip().upper()
        if not re.fullmatch(r"[A-Z0-9][A-Z0-9_-]{2,31}", code):
            raise serializers.ValidationError("Use 3-32 characters: uppercase letters, numbers, underscore, or hyphen.")
        return code

    def validate(self, attrs):
        discount_type = attrs.get("discount_type", getattr(self.instance, "discount_type", PromoCode.DiscountType.PERCENTAGE))
        discount_value = int(attrs.get("discount_value", getattr(self.instance, "discount_value", 0)) or 0)
        bonus_amount = int(attrs.get("bonus_amount", getattr(self.instance, "bonus_amount", 0)) or 0)
        starts_at = attrs.get("starts_at", getattr(self.instance, "starts_at", None))
        ends_at = attrs.get("ends_at", getattr(self.instance, "ends_at", None))
        per_user_limit = int(attrs.get("per_user_limit", getattr(self.instance, "per_user_limit", 1)) or 0)

        if discount_type == PromoCode.DiscountType.PERCENTAGE and discount_value > 100:
            raise serializers.ValidationError({"discount_value": "Percentage discounts cannot exceed 100."})
        if discount_value <= 0 and bonus_amount <= 0:
            raise serializers.ValidationError("Set either a discount amount/percentage or a wallet bonus.")
        if starts_at and ends_at and ends_at <= starts_at:
            raise serializers.ValidationError({"ends_at": "End time must be after start time."})
        return attrs


class AdminPromoRedemptionSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)
    transaction_id = serializers.UUIDField(source="transaction.id", read_only=True, allow_null=True)
    transaction_status = serializers.CharField(source="transaction.status", read_only=True, allow_null=True)

    class Meta:
        model = PromoRedemption
        fields = [
            "id",
            "code",
            "campaign_type",
            "original_amount",
            "discount_amount",
            "bonus_amount",
            "metadata",
            "redeemed_at",
            "username",
            "user_email",
            "transaction_id",
            "transaction_status",
        ]


class PlatformSettingSerializer(serializers.ModelSerializer):
    gst_percentage = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        min_value=0,
        max_value=100,
        coerce_to_string=False,
    )

    class Meta:
        model = PlatformSetting
        fields = [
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
            "kyc_enabled",
            "withdrawal_admin_upi",
            "withdrawal_otp_verification_enabled",
            "updated_at",
        ]


class PublicSiteSettingSerializer(serializers.ModelSerializer):
    gst_percentage = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        min_value=0,
        max_value=100,
        coerce_to_string=False,
    )

    class Meta:
        model = PlatformSetting
        fields = [
            "website_name",
            "website_logo",
            "favicon_icon",
            "support_email",
            "maintenance_mode",
            "facebook_auth_enabled",
            "discord_auth_enabled",
            "gst_enabled",
            "gst_percentage",
            "kyc_enabled",
            "withdrawal_admin_upi",
            "withdrawal_otp_verification_enabled",
            "updated_at",
        ]


class AdminPromotionalEmailRequestSerializer(serializers.Serializer):
    recipient_mode = serializers.ChoiceField(choices=PromotionalEmailCampaign.RecipientMode.choices)
    selected_user_id = serializers.UUIDField(required=False, allow_null=True)
    filters = serializers.DictField(required=False)
    subject = serializers.CharField(max_length=200)
    body = serializers.CharField()

    def validate(self, attrs):
        recipient_mode = attrs["recipient_mode"]
        selected_user_id = attrs.get("selected_user_id")
        filters = dict(attrs.get("filters") or {})

        if recipient_mode == PromotionalEmailCampaign.RecipientMode.SELECTED_PLAYER and not selected_user_id:
            raise serializers.ValidationError({"selected_user_id": "This field is required for selected_player mode."})

        normalized_filters: dict[str, object] = {"active_only": bool(filters.get("active_only", True))}
        role_value = str(filters.get("role") or "all").strip().lower()
        if role_value in {"all", User.Role.PLAYER, User.Role.CAPTAIN}:
            normalized_filters["role"] = role_value
        if "email_verified" in filters:
            normalized_filters["email_verified"] = bool(filters.get("email_verified"))
        if "phone_verified" in filters:
            normalized_filters["phone_verified"] = bool(filters.get("phone_verified"))
        if "kyc_verified" in filters:
            normalized_filters["kyc_verified"] = bool(filters.get("kyc_verified"))

        attrs["subject"] = attrs["subject"].strip()
        attrs["body"] = attrs["body"].strip()
        attrs["filters"] = normalized_filters

        if not attrs["subject"]:
            raise serializers.ValidationError({"subject": "Subject cannot be empty."})
        if not attrs["body"]:
            raise serializers.ValidationError({"body": "Message body cannot be empty."})

        return attrs


class AdminPromotionalEmailCampaignSerializer(serializers.ModelSerializer):
    created_by_username = serializers.CharField(source="created_by.username", read_only=True, allow_null=True)

    class Meta:
        model = PromotionalEmailCampaign
        fields = [
            "id",
            "recipient_mode",
            "recipient_filters",
            "subject",
            "body",
            "status",
            "total_recipients",
            "sent_count",
            "failed_count",
            "created_by_username",
            "sent_at",
            "created_at",
            "updated_at",
        ]


class AdminPromotionalEmailDeliverySerializer(serializers.ModelSerializer):
    recipient_username = serializers.CharField(source="recipient_user.username", read_only=True, allow_null=True)

    class Meta:
        model = PromotionalEmailDelivery
        fields = [
            "id",
            "recipient_email",
            "recipient_username",
            "status",
            "failure_reason",
            "attempts",
            "sent_at",
            "created_at",
        ]


class AdminPromotionalEmailPreviewView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request):
        serializer = AdminPromotionalEmailRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        recipients_qs = _build_promotional_recipient_queryset(
            mode=payload["recipient_mode"],
            selected_user_id=payload.get("selected_user_id"),
            filters=payload.get("filters"),
        )
        recipients = list(recipients_qs.only("id", "username", "email").order_by("-created_at"))
        if not recipients:
            return Response({"detail": "No recipients found for the selected target rules."}, status=status.HTTP_400_BAD_REQUEST)

        preview_html = render_promotional_email_html(subject=payload["subject"], body_text=payload["body"])
        return Response(
            {
                "preview": {
                    "subject": payload["subject"],
                    "html": preview_html,
                    "body": payload["body"],
                },
                "recipient_summary": {
                    "recipient_mode": payload["recipient_mode"],
                    "total": len(recipients),
                    "sample": [
                        {
                            "id": str(user.id),
                            "username": user.username,
                            "email": user.email,
                        }
                        for user in recipients[:15]
                    ],
                },
            }
        )


class AdminPromotionalEmailListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request):
        limit = max(1, min(100, int(request.query_params.get("limit", 25))))
        status_filter = str(request.query_params.get("status") or "").strip().lower()

        queryset = PromotionalEmailCampaign.objects.select_related("created_by").order_by("-created_at")
        if status_filter and status_filter != "all":
            queryset = queryset.filter(status=status_filter)

        campaigns = list(queryset[:limit])
        campaign_ids = [campaign.id for campaign in campaigns]
        recent_deliveries: dict[str, list[dict]] = {str(campaign_id): [] for campaign_id in campaign_ids}
        if campaign_ids:
            delivery_qs = (
                PromotionalEmailDelivery.objects.select_related("recipient_user")
                .filter(campaign_id__in=campaign_ids)
                .order_by("-created_at")[: (len(campaign_ids) * 5)]
            )
            for delivery in delivery_qs:
                key = str(delivery.campaign_id)
                if len(recent_deliveries[key]) >= 5:
                    continue
                recent_deliveries[key].append(AdminPromotionalEmailDeliverySerializer(delivery).data)

        return Response(
            {
                "results": [
                    {
                        **AdminPromotionalEmailCampaignSerializer(campaign).data,
                        "recent_deliveries": recent_deliveries.get(str(campaign.id), []),
                    }
                    for campaign in campaigns
                ]
            }
        )

    def post(self, request):
        serializer = AdminPromotionalEmailRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        recipients_qs = _build_promotional_recipient_queryset(
            mode=payload["recipient_mode"],
            selected_user_id=payload.get("selected_user_id"),
            filters=payload.get("filters"),
        )
        recipients = list(recipients_qs.only("id", "username", "email").order_by("-created_at"))
        if not recipients:
            return Response({"detail": "No recipients found for the selected target rules."}, status=status.HTTP_400_BAD_REQUEST)

        campaign = PromotionalEmailCampaign.objects.create(
            created_by=request.user,
            recipient_mode=payload["recipient_mode"],
            recipient_filters=payload.get("filters") or {},
            subject=payload["subject"],
            body=payload["body"],
            total_recipients=len(recipients),
        )

        sent_count = 0
        failed_count = 0
        now = timezone.now()
        delivery_objects: list[PromotionalEmailDelivery] = []

        for recipient in recipients:
            failure_reason = None
            sent_ok = False
            try:
                sent_ok = send_promotional_email(
                    to_email=recipient.email,
                    subject=campaign.subject,
                    body_text=campaign.body,
                )
            except Exception as exc:  # noqa: BLE001
                logger.exception("promotional email send failed campaign=%s user=%s", campaign.id, recipient.id)
                failure_reason = str(exc)

            if sent_ok:
                sent_count += 1
                delivery_status = PromotionalEmailDelivery.Status.SENT
                sent_at = now
            else:
                failed_count += 1
                delivery_status = PromotionalEmailDelivery.Status.FAILED
                sent_at = None
                if not failure_reason:
                    failure_reason = "Email transport rejected the request."

            delivery_objects.append(
                PromotionalEmailDelivery(
                    campaign=campaign,
                    recipient_user=recipient,
                    recipient_email=recipient.email,
                    status=delivery_status,
                    failure_reason=failure_reason,
                    attempts=1,
                    sent_at=sent_at,
                    metadata={"username": recipient.username},
                )
            )

        PromotionalEmailDelivery.objects.bulk_create(delivery_objects, batch_size=500)
        campaign.sent_count = sent_count
        campaign.failed_count = failed_count
        if sent_count == 0:
            campaign.status = PromotionalEmailCampaign.Status.FAILED
        elif failed_count > 0:
            campaign.status = PromotionalEmailCampaign.Status.PARTIAL
        else:
            campaign.status = PromotionalEmailCampaign.Status.SENT
        campaign.sent_at = timezone.now()
        campaign.save(update_fields=["sent_count", "failed_count", "status", "sent_at", "updated_at"])

        return Response(
            {
                "detail": "Promotional email campaign processed.",
                "campaign": AdminPromotionalEmailCampaignSerializer(campaign).data,
            },
            status=status.HTTP_201_CREATED,
        )


class AdminPromotionalEmailResendFailedView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, _request, campaign_id):
        campaign = PromotionalEmailCampaign.objects.filter(id=campaign_id).first()
        if campaign is None:
            return Response({"detail": "Campaign not found."}, status=status.HTTP_404_NOT_FOUND)

        failed_rows = list(
            PromotionalEmailDelivery.objects.select_related("recipient_user")
            .filter(campaign=campaign, status=PromotionalEmailDelivery.Status.FAILED)
            .order_by("created_at")
        )
        if not failed_rows:
            return Response({"detail": "No failed deliveries found for this campaign."})

        resend_sent = 0
        resend_failed = 0
        now = timezone.now()
        for delivery in failed_rows:
            sent_ok = False
            failure_reason = None
            try:
                sent_ok = send_promotional_email(
                    to_email=delivery.recipient_email,
                    subject=campaign.subject,
                    body_text=campaign.body,
                )
            except Exception as exc:  # noqa: BLE001
                logger.exception("promotional resend failed campaign=%s delivery=%s", campaign.id, delivery.id)
                failure_reason = str(exc)

            delivery.attempts = int(delivery.attempts or 0) + 1
            if sent_ok:
                resend_sent += 1
                delivery.status = PromotionalEmailDelivery.Status.SENT
                delivery.failure_reason = None
                delivery.sent_at = now
            else:
                resend_failed += 1
                delivery.status = PromotionalEmailDelivery.Status.FAILED
                if failure_reason:
                    delivery.failure_reason = failure_reason
            delivery.save(update_fields=["attempts", "status", "failure_reason", "sent_at", "updated_at"])

        total_sent = PromotionalEmailDelivery.objects.filter(campaign=campaign, status=PromotionalEmailDelivery.Status.SENT).count()
        total_failed = PromotionalEmailDelivery.objects.filter(campaign=campaign, status=PromotionalEmailDelivery.Status.FAILED).count()
        campaign.sent_count = total_sent
        campaign.failed_count = total_failed
        if total_sent == 0:
            campaign.status = PromotionalEmailCampaign.Status.FAILED
        elif total_failed > 0:
            campaign.status = PromotionalEmailCampaign.Status.PARTIAL
        else:
            campaign.status = PromotionalEmailCampaign.Status.SENT
        campaign.save(update_fields=["sent_count", "failed_count", "status", "updated_at"])

        return Response(
            {
                "detail": "Failed promotional emails reprocessed.",
                "campaign": AdminPromotionalEmailCampaignSerializer(campaign).data,
                "resend_summary": {
                    "sent": resend_sent,
                    "failed": resend_failed,
                },
            }
        )


class AdminNotificationDispatchRequestSerializer(serializers.Serializer):
    recipient_mode = serializers.ChoiceField(choices=AdminNotificationDispatch.RecipientMode.choices)
    selected_user_id = serializers.UUIDField(required=False, allow_null=True)
    tournament_id = serializers.UUIDField(required=False, allow_null=True)
    filters = serializers.DictField(required=False)
    notification_type = serializers.ChoiceField(choices=AdminNotificationDispatch.NotificationType.choices)
    title = serializers.CharField(max_length=150)
    message = serializers.CharField()

    def validate(self, attrs):
        recipient_mode = attrs["recipient_mode"]
        selected_user_id = attrs.get("selected_user_id")
        tournament_id = attrs.get("tournament_id")

        if recipient_mode == AdminNotificationDispatch.RecipientMode.SELECTED_PLAYER and not selected_user_id:
            raise serializers.ValidationError({"selected_user_id": "This field is required for selected_player mode."})

        if recipient_mode == AdminNotificationDispatch.RecipientMode.TOURNAMENT_PARTICIPANTS and not tournament_id:
            raise serializers.ValidationError({"tournament_id": "This field is required for tournament_participants mode."})

        filters = dict(attrs.get("filters") or {})
        normalized_filters: dict[str, object] = {"active_only": bool(filters.get("active_only", True))}
        role_value = str(filters.get("role") or "all").strip().lower()
        if role_value in {"all", User.Role.PLAYER, User.Role.CAPTAIN}:
            normalized_filters["role"] = role_value
        if "email_verified" in filters:
            normalized_filters["email_verified"] = bool(filters.get("email_verified"))
        if "phone_verified" in filters:
            normalized_filters["phone_verified"] = bool(filters.get("phone_verified"))
        if "kyc_verified" in filters:
            normalized_filters["kyc_verified"] = bool(filters.get("kyc_verified"))
        attrs["filters"] = normalized_filters

        attrs["title"] = attrs["title"].strip()
        attrs["message"] = attrs["message"].strip()
        if not attrs["title"]:
            raise serializers.ValidationError({"title": "Title cannot be empty."})
        if not attrs["message"]:
            raise serializers.ValidationError({"message": "Message cannot be empty."})
        return attrs


class AdminNotificationDispatchSerializer(serializers.ModelSerializer):
    created_by_username = serializers.CharField(source="created_by.username", read_only=True, allow_null=True)
    target_tournament_id = serializers.UUIDField(source="target_tournament.id", read_only=True, allow_null=True)
    target_tournament_title = serializers.CharField(source="target_tournament.title", read_only=True, allow_null=True)

    class Meta:
        model = AdminNotificationDispatch
        fields = [
            "id",
            "recipient_mode",
            "notification_type",
            "title",
            "message",
            "recipient_filters",
            "status",
            "total_recipients",
            "sent_count",
            "failed_count",
            "created_by_username",
            "target_tournament_id",
            "target_tournament_title",
            "sent_at",
            "created_at",
        ]


class AdminNotificationDeliverySerializer(serializers.ModelSerializer):
    recipient_username = serializers.CharField(source="recipient_user.username", read_only=True, allow_null=True)

    class Meta:
        model = AdminNotificationDelivery
        fields = [
            "id",
            "recipient_username",
            "status",
            "error_message",
            "created_at",
        ]


class AdminNotificationDispatchListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request):
        limit = max(1, min(100, int(request.query_params.get("limit", 25))))
        status_filter = str(request.query_params.get("status") or "").strip().lower()
        type_filter = str(request.query_params.get("notification_type") or "").strip().lower()

        queryset = AdminNotificationDispatch.objects.select_related("created_by", "target_tournament").order_by("-created_at")
        if status_filter and status_filter != "all":
            queryset = queryset.filter(status=status_filter)
        if type_filter and type_filter != "all":
            queryset = queryset.filter(notification_type=type_filter)

        dispatches = list(queryset[:limit])
        dispatch_ids = [item.id for item in dispatches]
        recent_deliveries: dict[str, list[dict]] = {str(dispatch_id): [] for dispatch_id in dispatch_ids}
        if dispatch_ids:
            deliveries = (
                AdminNotificationDelivery.objects.select_related("recipient_user")
                .filter(dispatch_id__in=dispatch_ids)
                .order_by("-created_at")[: (len(dispatch_ids) * 5)]
            )
            for delivery in deliveries:
                key = str(delivery.dispatch_id)
                if len(recent_deliveries[key]) >= 5:
                    continue
                recent_deliveries[key].append(AdminNotificationDeliverySerializer(delivery).data)

        return Response(
            {
                "results": [
                    {
                        **AdminNotificationDispatchSerializer(item).data,
                        "recent_deliveries": recent_deliveries.get(str(item.id), []),
                    }
                    for item in dispatches
                ]
            }
        )

    def post(self, request):
        serializer = AdminNotificationDispatchRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = serializer.validated_data

        recipients_qs = _build_admin_notification_recipient_queryset(
            mode=payload["recipient_mode"],
            selected_user_id=payload.get("selected_user_id"),
            tournament_id=payload.get("tournament_id"),
            filters=payload.get("filters"),
        )
        raw_recipients = list(recipients_qs.only("id", "username", "email").order_by("-created_at"))
        # Defensive dedupe for join-heavy recipient queries.
        recipients: list[User] = []
        seen_recipient_ids: set[str] = set()
        for recipient in raw_recipients:
            key = str(recipient.id)
            if key in seen_recipient_ids:
                continue
            seen_recipient_ids.add(key)
            recipients.append(recipient)
        if not recipients:
            return Response({"detail": "No recipients found for the selected target rules."}, status=status.HTTP_400_BAD_REQUEST)

        dispatch = AdminNotificationDispatch.objects.create(
            created_by=request.user,
            recipient_mode=payload["recipient_mode"],
            target_tournament_id=payload.get("tournament_id"),
            recipient_filters=payload.get("filters") or {},
            notification_type=payload["notification_type"],
            title=payload["title"],
            message=payload["message"],
            total_recipients=len(recipients),
        )

        notification_kind = ADMIN_NOTIFICATION_KIND_MAP.get(
            payload["notification_type"],
            Notification.Kind.INFO,
        )
        notification_category = ADMIN_NOTIFICATION_CATEGORY_MAP.get(
            payload["notification_type"],
            Notification.Category.GENERAL,
        )
        notification_action_url = "/dashboard"
        if notification_category in {Notification.Category.PAYMENT_STATUS, Notification.Category.WITHDRAWAL_STATUS, Notification.Category.REWARD}:
            notification_action_url = "/dashboard/wallet"
        elif notification_category in {Notification.Category.MATCH_UPDATE, Notification.Category.TOURNAMENT_START}:
            notification_action_url = "/dashboard/tournaments"
        now = timezone.now()
        failed_count = 0
        notification_rows = [
            Notification(
                user=recipient,
                type=notification_kind,
                category=notification_category,
                title=dispatch.title,
                message=dispatch.message,
                action_url=notification_action_url,
                metadata={"dispatch_id": str(dispatch.id), "notification_type": dispatch.notification_type},
            )
            for recipient in recipients
        ]

        try:
            created_notifications = Notification.objects.bulk_create(notification_rows, batch_size=500)
        except Exception as exc:  # noqa: BLE001
            logger.exception("admin notification dispatch failed dispatch=%s", dispatch.id)
            sent_count = 0
            failed_count = len(recipients)
            delivery_rows = [
                AdminNotificationDelivery(
                    dispatch=dispatch,
                    recipient_user=recipient,
                    status=AdminNotificationDelivery.Status.FAILED,
                    error_message=str(exc),
                )
                for recipient in recipients
            ]
        else:
            sent_count = len(created_notifications)
            delivery_rows = [
                AdminNotificationDelivery(
                    dispatch=dispatch,
                    recipient_user=recipient,
                    notification=notification,
                    status=AdminNotificationDelivery.Status.SENT,
                )
                for recipient, notification in zip(recipients, created_notifications)
            ]
            queue_web_push_for_notifications(created_notifications)

            for recipient in recipients:
                try:
                    invalidate_unread_cache(recipient.id)
                except Exception as cache_exc:  # noqa: BLE001
                    logger.warning(
                        "failed to invalidate unread cache for recipient=%s dispatch=%s error=%s",
                        recipient.id,
                        dispatch.id,
                        cache_exc,
                    )

        if delivery_rows:
            AdminNotificationDelivery.objects.bulk_create(delivery_rows, batch_size=500)

        dispatch.sent_count = sent_count
        dispatch.failed_count = failed_count
        if sent_count == 0:
            dispatch.status = AdminNotificationDispatch.Status.FAILED
        elif failed_count > 0:
            dispatch.status = AdminNotificationDispatch.Status.PARTIAL
        else:
            dispatch.status = AdminNotificationDispatch.Status.SENT
        dispatch.sent_at = now
        dispatch.save(update_fields=["sent_count", "failed_count", "status", "sent_at", "updated_at"])

        return Response(
            {
                "detail": "Notification dispatch completed.",
                "dispatch": AdminNotificationDispatchSerializer(dispatch).data,
            },
            status=status.HTTP_201_CREATED,
        )


class AdminTournamentListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def _base_queryset(self):
        return Tournament.objects.select_related("organizer", "tenant").annotate(
            occupied_slots_live=Count(
                "registrations",
                filter=~Q(registrations__approval_status=Registration.ApprovalStatus.REJECTED),
                distinct=True,
            )
        )

    def get(self, request):
        queryset = self._base_queryset().order_by("-created_at")

        search = (request.query_params.get("search") or "").strip()
        status_filter = (request.query_params.get("status") or "").strip()
        game_filter = (request.query_params.get("game") or "").strip()
        mode_filter = (request.query_params.get("mode") or "").strip()

        if search:
            queryset = queryset.filter(
                Q(title__icontains=search)
                | Q(organizer__username__icontains=search)
                | Q(tenant__name__icontains=search)
            )
        if status_filter and status_filter != "all":
            queryset = queryset.filter(status=status_filter)
        if game_filter and game_filter != "all":
            queryset = queryset.filter(game=game_filter)
        if mode_filter and mode_filter != "all":
            queryset = queryset.filter(team_size=mode_filter)

        summary = {
            "total": Tournament.objects.count(),
            "draft": Tournament.objects.filter(status=Tournament.Status.DRAFT).count(),
            "open": Tournament.objects.filter(status=Tournament.Status.OPEN).count(),
            "ongoing": Tournament.objects.filter(status=Tournament.Status.ONGOING).count(),
            "completed": Tournament.objects.filter(status=Tournament.Status.COMPLETED).count(),
            "cancelled": Tournament.objects.filter(status=Tournament.Status.CANCELLED).count(),
        }
        return Response({"summary": summary, "results": TournamentSerializer(queryset[:250], many=True).data})


class AdminTournamentDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, _request, tournament_id):
        tournament = (
            Tournament.objects.select_related("organizer", "tenant")
            .filter(id=tournament_id)
            .first()
        )
        if tournament is None:
            return Response({"detail": "Tournament not found."}, status=status.HTTP_404_NOT_FOUND)

        try:
            sync_tournament_match_plan(tournament)
        except MatchPlanError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        registrations_qs = (
            Registration.objects.filter(tournament=tournament)
            .select_related("team__captain")
            .prefetch_related("team__members__user")
            .order_by("slot_number", "registered_at")
        )

        registrations_payload = []
        for registration in registrations_qs:
            team_members = list(registration.team.members.all())
            players_payload = [
                {
                    "user_id": str(member.user_id),
                    "username": member.user.username,
                    "email": member.user.email,
                    "in_game_name": member.in_game_name,
                }
                for member in team_members
            ]
            if not players_payload:
                players_payload.append(
                    {
                        "user_id": str(registration.team.captain_id),
                        "username": registration.team.captain.username,
                        "email": registration.team.captain.email,
                        "in_game_name": registration.team.captain.display_name or registration.team.captain.username,
                    }
                )
            registrations_payload.append(
                {
                    "id": str(registration.id),
                    "slot_number": registration.slot_number,
                    "payment_status": registration.payment_status,
                    "approval_status": registration.approval_status,
                    "registered_at": registration.registered_at,
                    "team": {
                        "id": str(registration.team_id),
                        "name": registration.team.name,
                        "tag": registration.team.tag,
                        "logo_url": registration.team.logo_url,
                        "captain_username": registration.team.captain.username,
                        "member_count": len(players_payload),
                    },
                    "players": players_payload,
                }
            )

        standings = (
            MatchResult.objects.filter(match__tournament=tournament)
            .values("team_id", "team__name")
            .annotate(
                total_points=Sum("total_points"),
                kills=Sum("kills"),
                placement_points=Sum("placement_points"),
                kill_points=Sum("kill_points"),
            )
            .order_by("-total_points", "-kills", "team__name")
        )
        winners_payload = []
        prize_distribution = tournament.prize_distribution or {}
        for index, row in enumerate(standings[:3], start=1):
            winners_payload.append(
                {
                    "position": index,
                    "team_id": str(row["team_id"]),
                    "team_name": row["team__name"],
                    "total_points": int(row["total_points"] or 0),
                    "kills": int(row["kills"] or 0),
                    "placement_points": int(row["placement_points"] or 0),
                    "kill_points": int(row["kill_points"] or 0),
                    "prize_amount": int(prize_distribution.get(str(index), 0)),
                }
            )

        match_plan_rows = build_tournament_match_plan_rows(tournament)
        return Response(
            {
                "tournament": TournamentSerializer(tournament).data,
                "required_match_count": get_required_match_count_for_game(tournament.game),
                "map_rotation": get_map_rotation_for_game(tournament.game),
                "match_schedule": match_plan_rows,
                "registrations": registrations_payload,
                "registration_summary": {
                    "total": len(registrations_payload),
                    "approved": sum(1 for r in registrations_payload if r["approval_status"] == Registration.ApprovalStatus.APPROVED),
                    "pending": sum(1 for r in registrations_payload if r["approval_status"] == Registration.ApprovalStatus.PENDING),
                    "rejected": sum(1 for r in registrations_payload if r["approval_status"] == Registration.ApprovalStatus.REJECTED),
                },
                "winners": winners_payload,
            }
        )


class AdminTournamentRegistrationDecisionView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, tournament_id, registration_id):
        exists = Registration.objects.filter(id=registration_id, tournament_id=tournament_id).exists()
        if not exists:
            return Response({"detail": "Registration not found for this tournament."}, status=status.HTTP_404_NOT_FOUND)
        return OrganizerRegistrationDecisionView().post(request, registration_id)


class AdminUserListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def _base_queryset(self):
        from kyc.models import KYCProfile, PhoneVerification

        pending_request_qs = CaptaincyRequest.objects.filter(
            user_id=OuterRef("pk"),
            status=CaptaincyRequest.Status.PENDING,
        )
        verified_phone_qs = PhoneVerification.objects.filter(
            user_id=OuterRef("pk"),
            status=PhoneVerification.Status.VERIFIED,
        )
        verified_kyc_qs = KYCProfile.objects.filter(
            user_id=OuterRef("pk"),
            status=KYCProfile.Status.VERIFIED,
        )
        kyc_status_qs = KYCProfile.objects.filter(user_id=OuterRef("pk")).values("status")[:1]

        return User.objects.annotate(
            has_pending_captaincy_request=Exists(pending_request_qs),
            has_verified_phone=Exists(verified_phone_qs),
            has_verified_kyc=Exists(verified_kyc_qs),
            annotated_kyc_status=Subquery(kyc_status_qs),
        )

    def get(self, request):
        queryset = self._base_queryset().order_by("-created_at")
        search = (request.query_params.get("search") or "").strip()
        role_filter = (request.query_params.get("role") or "").strip()
        status_filter = (request.query_params.get("status") or "").strip().lower()
        verification_filter = (request.query_params.get("verification") or "").strip().lower()

        if search:
            queryset = queryset.filter(
                Q(username__icontains=search)
                | Q(email__icontains=search)
                | Q(display_name__icontains=search)
                | Q(full_name__icontains=search)
                | Q(phone_number__icontains=search)
            )
        if role_filter and role_filter != "all":
            queryset = queryset.filter(role=role_filter)
        if status_filter == "active":
            queryset = queryset.filter(is_active=True)
        elif status_filter in {"inactive", "deactivated"}:
            queryset = queryset.filter(is_active=False)
        if verification_filter == "email_verified":
            queryset = queryset.filter(is_email_verified=True)
        elif verification_filter == "phone_verified":
            queryset = queryset.filter(has_verified_phone=True)
        elif verification_filter == "kyc_verified":
            queryset = queryset.filter(has_verified_kyc=True)
        elif verification_filter == "unverified":
            queryset = queryset.filter(
                Q(is_email_verified=False) | Q(has_verified_phone=False) | Q(has_verified_kyc=False)
            )

        total_users = User.objects.count()
        summary = {
            "total_users": total_users,
            "players": User.objects.filter(role=User.Role.PLAYER).count(),
            "captains": User.objects.filter(role=User.Role.CAPTAIN).count(),
            "organizers": User.objects.filter(role=User.Role.ORGANIZER).count(),
            "admins": User.objects.filter(role=User.Role.ADMIN).count(),
            "active_users": User.objects.filter(is_active=True).count(),
            "inactive_users": User.objects.filter(is_active=False).count(),
        }
        return Response({"summary": summary, "results": AdminUserSerializer(queryset[:300], many=True).data})

    def post(self, request):
        serializer = AdminUserCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        response_data = AdminUserSerializer(
            self._base_queryset().get(id=user.id)
        ).data
        return Response({"detail": "User created successfully.", "user": response_data}, status=status.HTTP_201_CREATED)


class AdminUserDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def _annotated_user_queryset(self):
        return AdminUserListView()._base_queryset()

    def get(self, _request, user_id):
        target_user = self._annotated_user_queryset().filter(id=user_id).first()
        if target_user is None:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)

        from kyc.models import KYCProfile, PhoneVerification

        kyc = KYCProfile.objects.filter(user=target_user).first()
        phone_verification = (
            PhoneVerification.objects.filter(
                user=target_user,
                status=PhoneVerification.Status.VERIFIED,
            )
            .order_by("-verified_at")
            .first()
        )

        teams_qs = (
            Team.objects.filter(Q(captain=target_user) | Q(members__user=target_user))
            .select_related("tournament", "captain")
            .annotate(member_count=Count("members", distinct=True))
            .distinct()
            .order_by("-created_at")
        )
        teams_payload = [
            {
                "id": str(team.id),
                "name": team.name,
                "tag": team.tag,
                "logo_url": team.logo_url,
                "member_count": int(team.member_count or 0),
                "is_captain": team.captain_id == target_user.id,
                "tournament": (
                    {
                        "id": str(team.tournament_id),
                        "title": team.tournament.title,
                        "status": team.tournament.status,
                        "game": team.tournament.game,
                    }
                    if team.tournament_id and team.tournament
                    else None
                ),
            }
            for team in teams_qs[:20]
        ]

        registrations_qs = (
            Registration.objects.filter(
                Q(team__captain=target_user) | Q(team__members__user=target_user)
            )
            .select_related("tournament", "team")
            .exclude(approval_status=Registration.ApprovalStatus.REJECTED)
            .order_by("-registered_at")
            .distinct()
        )
        tournaments_payload = []
        seen_registration_ids: set[str] = set()
        for registration in registrations_qs:
            registration_id = str(registration.id)
            if registration_id in seen_registration_ids:
                continue
            seen_registration_ids.add(registration_id)
            tournaments_payload.append(
                {
                    "registration_id": registration_id,
                    "registered_at": registration.registered_at,
                    "payment_status": registration.payment_status,
                    "approval_status": registration.approval_status,
                    "slot_number": registration.slot_number,
                    "team": {
                        "id": str(registration.team_id),
                        "name": registration.team.name,
                        "tag": registration.team.tag,
                    },
                    "tournament": {
                        "id": str(registration.tournament_id),
                        "title": registration.tournament.title,
                        "status": registration.tournament.status,
                        "game": registration.tournament.game,
                        "team_size": registration.tournament.team_size,
                        "start_date": registration.tournament.start_date,
                    },
                }
            )
            if len(tournaments_payload) >= 40:
                break

        return Response(
            {
                "user": AdminUserSerializer(target_user).data,
                "kyc": {
                    "status": kyc.status if kyc else "not_started",
                    "is_verified": bool(kyc and kyc.is_verified),
                    "reviewed_at": kyc.reviewed_at if kyc else None,
                    "rejection_reason": kyc.rejection_reason if kyc else None,
                },
                "verification": {
                    "email_verified": target_user.is_email_verified,
                    "phone_verified": phone_verification is not None,
                    "phone_number": phone_verification.phone_number if phone_verification else None,
                    "phone_verified_at": phone_verification.verified_at if phone_verification else None,
                },
                "teams": teams_payload,
                "tournament_history": tournaments_payload,
            }
        )

    def patch(self, request, user_id):
        target_user = User.objects.filter(id=user_id).first()
        if target_user is None:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = AdminUserUpdateSerializer(target_user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        refreshed = self._annotated_user_queryset().get(id=target_user.id)
        return Response({"detail": "User updated successfully.", "user": AdminUserSerializer(refreshed).data})

    def delete(self, request, user_id):
        target_user = User.objects.filter(id=user_id).first()
        if target_user is None:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)
        if target_user.id == request.user.id:
            return Response({"detail": "You cannot delete your own admin account."}, status=status.HTTP_400_BAD_REQUEST)

        target_user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminUserDeactivateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, user_id):
        target_user = User.objects.filter(id=user_id).first()
        if target_user is None:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)
        if target_user.id == request.user.id:
            return Response({"detail": "You cannot deactivate your own admin account."}, status=status.HTTP_400_BAD_REQUEST)

        serializer = AdminUserDeactivateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_user.is_active = serializer.validated_data["is_active"]
        target_user.save(update_fields=["is_active"])
        updated_user = AdminUserListView()._base_queryset().get(id=target_user.id)
        return Response(
            {
                "detail": "User status updated successfully.",
                "user": AdminUserSerializer(updated_user).data,
            }
        )


class AdminCaptainAssignmentSerializer(serializers.Serializer):
    is_captain = serializers.BooleanField(required=True)

    def validate(self, attrs):
        target_user: User = self.context["target_user"]
        assign_captain = attrs["is_captain"]

        if target_user.role not in {User.Role.PLAYER, User.Role.CAPTAIN}:
            raise serializers.ValidationError("Only player accounts can be assigned as captains.")

        captains_team_count = Team.objects.filter(captain=target_user).count()
        team_membership_count = TeamMember.objects.filter(user=target_user).count()

        if assign_captain and team_membership_count > 0 and captains_team_count == 0:
            raise serializers.ValidationError(
                "This player is already in a team. Remove them from that team before assigning captain role."
            )

        if not assign_captain and captains_team_count > 0:
            raise serializers.ValidationError(
                "Captain role cannot be removed while the user still captains a team."
            )

        return attrs


class AdminUserCaptainAssignmentView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, user_id):
        target_user = User.objects.filter(id=user_id).first()
        if target_user is None:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = AdminCaptainAssignmentSerializer(
            data=request.data,
            context={"target_user": target_user},
        )
        serializer.is_valid(raise_exception=True)

        should_be_captain = serializer.validated_data["is_captain"]
        next_role = User.Role.CAPTAIN if should_be_captain else User.Role.PLAYER

        if target_user.role != next_role:
            target_user.role = next_role
            target_user.save(update_fields=["role"])

        if should_be_captain:
            pending_request = (
                CaptaincyRequest.objects.filter(
                    user=target_user,
                    status=CaptaincyRequest.Status.PENDING,
                )
                .order_by("-created_at")
                .first()
            )
            if pending_request:
                has_team = Team.objects.filter(captain=target_user).exists() or TeamMember.objects.filter(user=target_user).exists()
                if not has_team:
                    created_team = Team.objects.create(
                        name=pending_request.requested_team_name,
                        tag=pending_request.requested_team_tag or None,
                        captain=target_user,
                    )
                    TeamMember.objects.create(
                        team=created_team,
                        user=target_user,
                        in_game_name=target_user.username,
                    )

                pending_request.status = CaptaincyRequest.Status.APPROVED
                pending_request.reviewed_by = request.user
                pending_request.reviewed_at = timezone.now()
                pending_request.save(update_fields=["status", "reviewed_by", "reviewed_at", "updated_at"])

        return Response(
            {
                "detail": "Captain assignment updated.",
                "user": AdminUserSerializer(target_user).data,
            }
        )


class AdminPromoCodeListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request):
        status_filter = str(request.query_params.get("status") or "all").strip().lower()
        campaign_type = str(request.query_params.get("campaign_type") or "all").strip().lower()
        query = str(request.query_params.get("q") or "").strip()

        queryset = PromoCode.objects.annotate(redemption_count=Count("redemptions")).select_related("created_by")
        if status_filter == "active":
            queryset = queryset.filter(is_active=True)
        elif status_filter == "inactive":
            queryset = queryset.filter(is_active=False)
        if campaign_type and campaign_type != "all":
            queryset = queryset.filter(campaign_type=campaign_type)
        if query:
            queryset = queryset.filter(Q(code__icontains=query) | Q(title__icontains=query))

        return Response({"results": AdminPromoCodeSerializer(queryset[:200], many=True).data})

    def post(self, request):
        serializer = AdminPromoCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        promo = serializer.save(created_by=request.user)
        promo = PromoCode.objects.annotate(redemption_count=Count("redemptions")).select_related("created_by").get(id=promo.id)
        return Response(AdminPromoCodeSerializer(promo).data, status=status.HTTP_201_CREATED)


class AdminPromoCodeDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get_object(self, promo_id):
        return PromoCode.objects.annotate(redemption_count=Count("redemptions")).select_related("created_by").filter(id=promo_id).first()

    def patch(self, request, promo_id):
        promo = self.get_object(promo_id)
        if promo is None:
            return Response({"detail": "Promo code not found."}, status=status.HTTP_404_NOT_FOUND)
        serializer = AdminPromoCodeSerializer(promo, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        promo = self.get_object(promo_id)
        return Response(AdminPromoCodeSerializer(promo).data)

    def delete(self, _request, promo_id):
        promo = self.get_object(promo_id)
        if promo is None:
            return Response(status=status.HTTP_204_NO_CONTENT)
        if PromoRedemption.objects.filter(promo=promo).exists():
            promo.is_active = False
            promo.save(update_fields=["is_active", "updated_at"])
            return Response({"detail": "Promo has redemptions and was deactivated instead of deleted."})
        promo.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminPromoRedemptionListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request):
        promo_id = request.query_params.get("promo_id")
        queryset = PromoRedemption.objects.select_related("promo", "user", "transaction").order_by("-redeemed_at")
        if promo_id:
            queryset = queryset.filter(promo_id=promo_id)
        return Response({"results": AdminPromoRedemptionSerializer(queryset[:200], many=True).data})


class AdminFinanceOverviewView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, request):
        status_filter = str(request.query_params.get("status") or "").strip().lower()
        type_filter = str(request.query_params.get("type") or "").strip().lower()
        query = str(request.query_params.get("q") or "").strip()
        date_from = str(request.query_params.get("date_from") or "").strip()
        date_to = str(request.query_params.get("date_to") or "").strip()

        has_custom_filters = bool(
            query
            or date_from
            or date_to
            or (status_filter and status_filter != "all")
            or (type_filter and type_filter != "all")
        )

        if not has_custom_filters:
            snapshot_payload = get_admin_finance_snapshot_response()
            return Response(
                {
                    "summary": snapshot_payload["summary"],
                    "daily": snapshot_payload.get("daily") or [],
                    "applied_filters": {
                        "status": status_filter or "all",
                        "type": type_filter or "all",
                        "q": query,
                        "date_from": date_from or None,
                        "date_to": date_to or None,
                    },
                    "transactions": snapshot_payload["transactions"],
                }
            )

        transaction_qs = Transaction.objects.select_related("user", "tournament", "invoice").order_by("-created_at")

        if status_filter and status_filter != "all":
            transaction_qs = transaction_qs.filter(status=status_filter)
        if type_filter and type_filter != "all":
            transaction_qs = transaction_qs.filter(type=type_filter)
        if query:
            transaction_qs = transaction_qs.filter(
                Q(description__icontains=query)
                | Q(external_reference__icontains=query)
                | Q(user__username__icontains=query)
                | Q(user__email__icontains=query)
                | Q(tournament__title__icontains=query)
            )
        if date_from:
            transaction_qs = transaction_qs.filter(created_at__date__gte=date_from)
        if date_to:
            transaction_qs = transaction_qs.filter(created_at__date__lte=date_to)

        total_count = transaction_qs.count()
        settled_qs = transaction_qs.filter(status=Transaction.Status.SUCCESS)

        summary = {
            "platform_revenue": (
                settled_qs.filter(type__in=[Transaction.Type.ENTRY_FEE, Transaction.Type.DEPOSIT])
                .aggregate(total=Sum("amount"))
                .get("total")
                or 0
            ),
            "entry_fees": (
                settled_qs.filter(type=Transaction.Type.ENTRY_FEE).aggregate(total=Sum("amount")).get("total")
                or 0
            ),
            "deposits": (
                settled_qs.filter(type=Transaction.Type.DEPOSIT).aggregate(total=Sum("amount")).get("total")
                or 0
            ),
            "prize_payouts": (
                settled_qs.filter(type=Transaction.Type.PRIZE_PAYOUT).aggregate(total=Sum("amount")).get("total")
                or 0
            ),
            "withdrawals": (
                settled_qs.filter(type=Transaction.Type.WITHDRAWAL).aggregate(total=Sum("amount")).get("total")
                or 0
            ),
            "refunds": (
                settled_qs.filter(type=Transaction.Type.REFUND).aggregate(total=Sum("amount")).get("total") or 0
            ),
            "referral_bonuses": (
                settled_qs.filter(type=Transaction.Type.REFERRAL_BONUS).aggregate(total=Sum("amount")).get("total")
                or 0
            ),
            "organizer_collections": (
                settled_qs.filter(type=Transaction.Type.TOURNAMENT_COLLECTION)
                .aggregate(total=Sum("amount"))
                .get("total")
                or 0
            ),
            "wallet_debits": (
                settled_qs.filter(type=Transaction.Type.WALLET_DEBIT)
                .aggregate(total=Sum("amount"))
                .get("total")
                or 0
            ),
            "total_count": total_count,
            "pending_count": transaction_qs.filter(status=Transaction.Status.PENDING).count(),
            "failed_count": transaction_qs.filter(status=Transaction.Status.FAILED).count(),
            "success_count": transaction_qs.filter(status=Transaction.Status.SUCCESS).count(),
        }

        return Response(
            {
                "summary": summary,
                "daily": [],
                "applied_filters": {
                    "status": status_filter or "all",
                    "type": type_filter or "all",
                    "q": query,
                    "date_from": date_from or None,
                    "date_to": date_to or None,
                },
                "transactions": AdminFinanceTransactionSerializer(transaction_qs[:120], many=True).data,
            }
        )


class AdminObservabilityView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, _request):
        return Response(get_observability_snapshot())


class AdminFinanceTransactionReconcileView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def post(self, request, transaction_id):
        tx = (
            Transaction.objects.select_related("user", "tournament")
            .filter(id=transaction_id)
            .first()
        )
        if tx is None:
            return Response({"detail": "Transaction not found."}, status=status.HTTP_404_NOT_FOUND)

        next_status = str(request.data.get("status") or "").strip().lower()
        note = str(request.data.get("note") or "").strip()
        if next_status not in {Transaction.Status.SUCCESS, Transaction.Status.FAILED}:
            return Response(
                {"detail": "status must be either 'success' or 'failed'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if tx.status != Transaction.Status.PENDING:
            return Response(
                {"detail": "Only pending transactions can be reconciled."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if tx.type != Transaction.Type.DEPOSIT:
            return Response(
                {"detail": "Only pending wallet top-up transactions can be reconciled here."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with db_transaction.atomic():
            locked_tx = Transaction.objects.select_for_update().select_related("user").get(id=tx.id)
            user = User.objects.select_for_update().get(id=locked_tx.user_id)
            metadata = dict(locked_tx.metadata or {})
            metadata.update(
                {
                    "admin_reconciled": True,
                    "admin_reconciled_by": str(request.user.id),
                    "admin_note": note or None,
                }
            )

            if next_status == Transaction.Status.SUCCESS:
                before, after = _wallet_credit(user, amount=locked_tx.amount)
                metadata["wallet_before"] = before
                metadata["wallet_after"] = after

            locked_tx.status = next_status
            locked_tx.metadata = metadata
            locked_tx.save(update_fields=["status", "metadata"])

            if next_status == Transaction.Status.SUCCESS:
                promo_application = promo_application_from_metadata(metadata)
                if promo_application.promo is not None:
                    finalize_promo_redemption(
                        application=promo_application,
                        user=user,
                        transaction=locked_tx,
                        metadata={"admin_reconciled": True, "transaction_id": str(locked_tx.id)},
                    )
                    if promo_application.bonus_amount > 0:
                        bonus_paise = promo_application.bonus_amount * 100
                        bonus_before, bonus_after = _wallet_credit(user, amount=bonus_paise)
                        Transaction.objects.create(
                            user=user,
                            type=Transaction.Type.PROMO_BONUS,
                            status=Transaction.Status.SUCCESS,
                            amount=bonus_paise,
                            description=f"Promo bonus for {promo_application.code}",
                            external_reference=f"PROMO-{promo_application.code}",
                            metadata={
                                "source_transaction_id": str(locked_tx.id),
                                "promo_code": promo_application.code,
                                "promo_id": str(promo_application.promo.id),
                                "wallet_before": bonus_before,
                                "wallet_after": bonus_after,
                                "admin_reconciled": True,
                            },
                        )

        if next_status == Transaction.Status.SUCCESS:
            try:
                generate_and_send_invoice_for_transaction(str(locked_tx.id))
            except Exception as exc:  # noqa: BLE001
                logger.exception("Failed to generate/send reconciled invoice for %s: %s", locked_tx.id, exc)

        return Response(
            {
                "detail": "Transaction reconciled.",
                "transaction": AdminFinanceTransactionSerializer(locked_tx).data,
            }
        )


class AdminSettingsView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsAdminRole]

    def get(self, _request):
        setting = PlatformSetting.singleton()
        return Response(PlatformSettingSerializer(setting).data)

    def patch(self, request):
        setting = PlatformSetting.singleton()
        serializer = PlatformSettingSerializer(setting, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class SiteSettingsView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, _request):
        setting = PlatformSetting.singleton()
        return Response(PublicSiteSettingSerializer(setting).data)


class OrganizerTenantSerializer(serializers.ModelSerializer):
    tournaments = serializers.SerializerMethodField()
    revenue = serializers.SerializerMethodField()
    verified = serializers.BooleanField(source="is_verified", read_only=True)

    class Meta:
        model = Tenant
        fields = [
            "id",
            "name",
            "slug",
            "logo_url",
            "banner_url",
            "primary_color",
            "description",
            "verified",
            "tournaments",
            "revenue",
            "created_at",
        ]

    def get_tournaments(self, obj: Tenant) -> int:
        return obj.tournaments.count()

    def get_revenue(self, obj: Tenant) -> int:
        revenue = 0
        for tournament in obj.tournaments.all():
            revenue += tournament.entry_fee * tournament.filled_slots
        return revenue


class OrganizerTenantUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150, required=False, allow_blank=False)
    slug = serializers.CharField(max_length=160, required=False, allow_blank=False)
    logo_url = serializers.URLField(required=False, allow_blank=True, allow_null=True)
    banner_url = serializers.URLField(required=False, allow_blank=True, allow_null=True)
    primary_color = serializers.CharField(max_length=16, required=False)
    description = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    def validate_slug(self, value):
        normalized = slugify(value)
        if not normalized:
            raise serializers.ValidationError("Slug must contain letters or numbers.")
        return normalized


class OrganizerTenantListView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsOrganizerOrAdminRole]

    def get(self, request):
        queryset = Tenant.objects.filter(owner=request.user).prefetch_related("tournaments").order_by("name")
        return Response({"results": OrganizerTenantSerializer(queryset, many=True).data})


class OrganizerTenantDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsOrganizerOrAdminRole]

    def patch(self, request, tenant_id):
        tenant = Tenant.objects.filter(id=tenant_id, owner=request.user).first()
        if tenant is None:
            return Response(
                {"detail": "Tenant not found for this organizer."},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = OrganizerTenantUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updates = serializer.validated_data

        for field in ("name", "slug", "primary_color"):
            if field in updates:
                setattr(tenant, field, updates[field])

        for field in ("logo_url", "banner_url", "description"):
            if field in updates:
                value = updates[field]
                setattr(tenant, field, value or None)

        try:
            tenant.save()
        except IntegrityError as exc:
            raise serializers.ValidationError({"slug": "A tenant with this slug already exists."}) from exc

        tenant = Tenant.objects.filter(id=tenant.id).prefetch_related("tournaments").first()
        return Response(OrganizerTenantSerializer(tenant).data)
