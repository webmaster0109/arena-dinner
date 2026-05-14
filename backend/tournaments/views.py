import logging
import heapq
import hashlib

from django.conf import settings
from django.db import transaction as db_transaction
from django.db import IntegrityError
from django.db.models import Count, F, Max, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from .notification_cache import get_unread_count, invalidate_unread_cache
from rest_framework import permissions, status, viewsets
from rest_framework.views import APIView
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from accounts.models import User
from accounts.security import get_client_ip
from accounts.wallets import WalletError, credit_wallet, debit_wallet
from config.observability import observe_event
from config.email_events import send_refund_initiated_email, send_tournament_room_code_email
from dashboards.read_models import get_tournament_leaderboard_rows
from dashboards.tasks import queue_tournament_leaderboard_snapshot_refresh
from .leaderboard import update_team_scores_bulk
from .match_plan import (
    MatchPlanError,
    build_tournament_match_plan_rows,
    get_map_rotation_for_game,
    get_required_match_count_for_game,
    get_round_robin_map_for_match_number,
    sync_tournament_match_plan,
)
from .tasks import push_leaderboard_delta
from .winner_emails import dispatch_winner_emails_by_distribution_id

from .models import (
    EmailEventLog,
    KillFeedEvent,
    Match,
    MatchSchedule,
    MatchResult,
    Notification,
    PrizeDistribution,
    PrizeDistributionEntry,
    Registration,
    RoomCodeEmailDelivery,
    RoomCodeEmailDispatch,
    ScoreEvent,
    Team,
    Tenant,
    TournamentBrandingKit,
    TournamentSponsorImpression,
    TournamentSponsorSlot,
    Tournament,
    TournamentTemplate,
    Transaction,
    WinnerEmailDeliveryLog,
)
from .serializers import (
    KillFeedEventSerializer,
    LeaderboardEntrySerializer,
    MatchScheduleSerializer,
    NotificationSerializer,
    PRESET_TEMPLATE_CATALOG,
    PrizeDistributionSerializer,
    TournamentTemplateSerializer,
    ScoreEventSerializer,
    TeamSerializer,
    TournamentBrandingKitSerializer,
    TournamentCalendarQuerySerializer,
    TournamentCalendarSerializer,
    TournamentSponsorSlotSerializer,
    SponsorImpressionTrackSerializer,
    TournamentSerializer,
    WinnerEmailDeliveryLogSerializer,
    RoomCodeEmailDispatchSerializer,
)
from .scheduling import detect_tournament_schedule_conflicts, get_upcoming_match_heap


logger = logging.getLogger(__name__)


def _sponsor_slot_is_visible(slot: TournamentSponsorSlot, *, now=None) -> bool:
    reference = now or timezone.now()
    if not slot.is_active:
        return False
    if slot.starts_at and slot.starts_at > reference:
        return False
    if slot.ends_at and slot.ends_at <= reference:
        return False
    if slot.max_impressions and slot.impressions_count >= slot.max_impressions:
        return False
    return True


def _build_sponsor_fingerprint(request, slot_id: str, bucket_hour) -> str:
    ip = get_client_ip(request) or "0.0.0.0"
    user_agent = str(request.META.get("HTTP_USER_AGENT") or "")[:240]
    x_device_id = str(request.headers.get("X-Device-ID") or "")[:120]
    user_id = (
        str(request.user.id)
        if getattr(request, "user", None) is not None and request.user.is_authenticated
        else "anon"
    )
    base = (
        f"{settings.SECRET_KEY}|{slot_id}|{bucket_hour.isoformat()}|"
        f"{ip}|{user_agent}|{x_device_id}|{user_id}"
    )
    return hashlib.sha256(base.encode("utf-8")).hexdigest()


class IsOrganizerOrAdmin(permissions.BasePermission):
    def has_permission(self, request, _view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role in {"organizer", "admin"}
        )


class TournamentTemplateViewSet(viewsets.ModelViewSet):
    queryset = TournamentTemplate.objects.select_related("organizer", "tenant")
    serializer_class = TournamentTemplateSerializer
    permission_classes = [IsOrganizerOrAdmin]

    def get_queryset(self):
        queryset = self.queryset
        user = self.request.user
        if user.role == "organizer":
            queryset = queryset.filter(organizer=user)

        tenant_id = self.request.query_params.get("tenant_id")
        if tenant_id:
            queryset = queryset.filter(tenant_id=tenant_id)

        game = self.request.query_params.get("game")
        if game and game != "all":
            queryset = queryset.filter(game=game)

        include_inactive = self.request.query_params.get("include_inactive") in {"1", "true", "yes"}
        if self.action == "list" and not include_inactive:
            queryset = queryset.filter(is_active=True)
        return queryset

    def _resolve_tenant_for_write(self, request, current_tenant: Tenant | None = None) -> Tenant | None:
        user = request.user
        tenant_field_provided = "tenant_id" in request.data or "tenant" in request.data
        raw_tenant_id = request.data.get("tenant_id", request.data.get("tenant"))

        if not tenant_field_provided:
            return current_tenant

        if raw_tenant_id in (None, "", "null"):
            return None

        tenant_queryset = Tenant.objects.all() if user.role == "admin" else Tenant.objects.filter(owner=user)
        try:
            tenant = tenant_queryset.filter(id=raw_tenant_id).first()
        except (ValueError, TypeError) as exc:
            raise ValidationError({"tenant": "Invalid tenant id."}) from exc
        if tenant is None:
            if user.role == "admin":
                raise ValidationError({"tenant": "Tenant not found."})
            raise ValidationError({"tenant": "Tenant not found for this organizer."})
        return tenant

    def perform_create(self, serializer):
        tenant = self._resolve_tenant_for_write(self.request)
        serializer.save(organizer=self.request.user, tenant=tenant)

    def perform_update(self, serializer):
        template: TournamentTemplate = serializer.instance
        tenant = self._resolve_tenant_for_write(self.request, current_tenant=template.tenant)
        serializer.save(tenant=tenant)

    @action(detail=False, methods=["get"], url_path="presets")
    def presets(self, _request):
        presets = []
        for preset_key, payload in PRESET_TEMPLATE_CATALOG.items():
            presets.append(
                {
                    "preset_key": preset_key,
                    "name": payload["name"],
                    "description": payload.get("description"),
                    "game": payload["game"],
                    "team_size": payload["team_size"],
                    "total_slots": payload["total_slots"],
                    "approval_mode": payload["approval_mode"],
                    "entry_fee": payload["entry_fee"],
                    "prize_pool": payload["prize_pool"],
                    "prize_distribution": payload["prize_distribution"],
                    "payout_split_rules": payload.get("prize_distribution", {}),
                    "mvp_prize": payload["mvp_prize"],
                    "map_rotation": get_map_rotation_for_game(payload["game"]),
                    "rule_pack": payload.get("rule_pack", {}),
                }
            )
        return Response(presets)

    @action(detail=False, methods=["post"], url_path="from-preset")
    def from_preset(self, request):
        preset_key = str(request.data.get("preset_key") or "").strip()
        if not preset_key:
            raise ValidationError({"preset_key": "preset_key is required."})
        preset = PRESET_TEMPLATE_CATALOG.get(preset_key)
        if preset is None:
            raise ValidationError({"preset_key": "Unknown preset_key."})

        tenant = self._resolve_tenant_for_write(request)
        requested_name = str(request.data.get("name") or "").strip()
        base_name = requested_name or preset["name"]
        name = base_name
        suffix = 2
        while TournamentTemplate.objects.filter(
            organizer=request.user,
            tenant=tenant,
            name=name,
        ).exists():
            name = f"{base_name} ({suffix})"
            suffix += 1

        template = TournamentTemplate.objects.create(
            organizer=request.user,
            tenant=tenant,
            name=name,
            description=preset.get("description"),
            preset_key=preset_key,
            game=preset["game"],
            team_size=preset["team_size"],
            total_slots=preset["total_slots"],
            entry_fee=preset["entry_fee"],
            prize_pool=preset["prize_pool"],
            prize_distribution=preset["prize_distribution"],
            mvp_prize=preset["mvp_prize"],
            rules=preset.get("rules"),
            rule_pack=preset.get("rule_pack", {}),
            payout_split_rules=preset.get("prize_distribution", {}),
            approval_mode=preset["approval_mode"],
            is_active=True,
        )
        return Response(TournamentTemplateSerializer(template).data, status=status.HTTP_201_CREATED)


class TournamentViewSet(viewsets.ModelViewSet):
    queryset = Tournament.objects.select_related("organizer", "tenant")
    serializer_class = TournamentSerializer

    def get_permissions(self):
        if self.action in {
            "create",
            "update",
            "partial_update",
            "destroy",
            "my",
            "room_code_email_recipients",
            "room_code_emails",
            "resend_room_code_emails",
        }:
            permission_classes = [IsOrganizerOrAdmin]
        else:
            permission_classes = [permissions.AllowAny]
        return [permission() for permission in permission_classes]

    def get_queryset(self):
        queryset = self.queryset.annotate(
            occupied_slots_live=Count(
                "registrations",
                filter=~Q(registrations__approval_status=Registration.ApprovalStatus.REJECTED),
                distinct=True,
            )
        )
        user = self.request.user
        is_privileged = bool(
            user.is_authenticated and user.role in {"organizer", "admin"}
        )

        search = self.request.query_params.get("search")
        game = self.request.query_params.get("game")
        status_filter = self.request.query_params.get("status")
        entry_type = self.request.query_params.get("entryType")
        organizer_filter = self.request.query_params.get("organizer")

        if organizer_filter == "me" and user.is_authenticated:
            queryset = queryset.filter(organizer=user)

        if self.action in {"update", "partial_update", "destroy"} and user.is_authenticated and user.role == "organizer":
            queryset = queryset.filter(organizer=user)

        # Public/player-facing endpoints:
        # - list: only open/ongoing
        # - detail/live data: include completed to allow "tournament over" views
        if not is_privileged:
            if self.action == "list":
                queryset = queryset.filter(status__in=[Tournament.Status.OPEN, Tournament.Status.ONGOING])
            elif self.action in {
                "retrieve",
                "teams",
                "leaderboard",
                "kill_feed",
                "match_plan",
                "match_flow",
                "active_match",
                "upcoming_matches",
                "live_matches",
                "overdue_matches",
            }:
                queryset = queryset.filter(
                    status__in=[
                        Tournament.Status.OPEN,
                        Tournament.Status.ONGOING,
                        Tournament.Status.COMPLETED,
                        Tournament.Status.CANCELLED,
                    ]
                )

        if search:
            queryset = queryset.filter(title__icontains=search)
        if game and game != "all":
            queryset = queryset.filter(game=game)
        if status_filter and status_filter != "all":
            queryset = queryset.filter(status=status_filter)
        if entry_type == "free":
            queryset = queryset.filter(entry_fee=0)
        elif entry_type == "paid":
            queryset = queryset.filter(entry_fee__gt=0)

        return queryset

    @action(detail=False, methods=["get"], url_path="calendar")
    def calendar(self, request):
        query_serializer = TournamentCalendarQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        params = query_serializer.validated_data
        now = timezone.now()

        queryset = (
            Tournament.objects.select_related("organizer", "tenant")
            .annotate(
                occupied_slots_live=Count(
                    "registrations",
                    filter=~Q(registrations__approval_status=Registration.ApprovalStatus.REJECTED),
                    distinct=True,
                ),
                calendar_at=Coalesce("start_date", "registration_deadline"),
            )
            .filter(
                is_private=False,
                status__in=[Tournament.Status.OPEN, Tournament.Status.ONGOING],
            )
            .filter(
                Q(status=Tournament.Status.ONGOING)
                | Q(start_date__gte=now)
                | Q(start_date__isnull=True, registration_deadline__gte=now)
                | Q(start_date__isnull=True, registration_deadline__isnull=True)
            )
        )

        search = params.get("search")
        if search:
            queryset = queryset.filter(Q(title__icontains=search) | Q(description__icontains=search))

        organizer = params.get("organizer")
        if organizer:
            queryset = queryset.filter(
                Q(tenant__name__icontains=organizer)
                | Q(organizer__username__icontains=organizer)
                | Q(organizer__display_name__icontains=organizer)
                | Q(organizer__full_name__icontains=organizer)
            )

        game = params.get("game", "all")
        if game != "all":
            queryset = queryset.filter(game=game)

        mode = params.get("mode", "all")
        if mode != "all":
            queryset = queryset.filter(team_size=mode)

        status_filter = params.get("status", "all")
        if status_filter != "all":
            queryset = queryset.filter(status=status_filter)

        entry_type = params.get("entry_type", "all")
        if entry_type == "free":
            queryset = queryset.filter(entry_fee=0)
        elif entry_type == "paid":
            queryset = queryset.filter(entry_fee__gt=0)

        date_from = params.get("date_from")
        if date_from:
            queryset = queryset.filter(calendar_at__date__gte=date_from)

        date_to = params.get("date_to")
        if date_to:
            queryset = queryset.filter(calendar_at__date__lte=date_to)

        queryset = queryset.order_by(
            F("calendar_at").asc(nulls_last=True),
            F("registration_deadline").asc(nulls_last=True),
            "title",
        )

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = TournamentCalendarSerializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = TournamentCalendarSerializer(queryset, many=True)
        return Response(serializer.data)

    def perform_create(self, serializer):
        tenant = self._resolve_tenant_for_write(self.request)
        organizer = self._resolve_organizer_for_create(self.request)
        serializer.save(organizer=organizer, tenant=tenant)

    def _resolve_organizer_for_create(self, request) -> User:
        user = request.user
        if user.role != User.Role.ADMIN:
            return user

        organizer_id = request.data.get("organizer_id")
        if organizer_id in (None, "", "null"):
            return user

        organizer = User.objects.filter(id=organizer_id).first()
        if organizer is None:
            raise ValidationError({"organizer_id": "Organizer user not found."})
        if organizer.role not in {User.Role.ORGANIZER, User.Role.ADMIN}:
            raise ValidationError({"organizer_id": "Selected user must be organizer or admin."})
        return organizer

    def _resolve_tenant_for_write(self, request, current_tenant: Tenant | None = None) -> Tenant | None:
        user = request.user
        tenant_field_provided = "tenant_id" in request.data or "tenant" in request.data
        raw_tenant_id = request.data.get("tenant_id", request.data.get("tenant"))

        if not tenant_field_provided:
            if current_tenant is not None:
                return current_tenant
            if user.role == "organizer":
                default_tenant = Tenant.objects.filter(owner=user).order_by("created_at").first()
                if default_tenant is None:
                    raise ValidationError(
                        {"tenant": "No organizer tenant configured. Ask admin to create tenant first."}
                    )
                return default_tenant
            return None

        if raw_tenant_id in (None, "", "null"):
            if user.role == "organizer":
                raise ValidationError({"tenant": "Organizer tournaments must be linked to one of your tenants."})
            return None

        tenant_queryset = Tenant.objects.all() if user.role == "admin" else Tenant.objects.filter(owner=user)
        try:
            tenant = tenant_queryset.filter(id=raw_tenant_id).first()
        except (ValueError, TypeError) as exc:
            raise ValidationError({"tenant": "Invalid tenant id."}) from exc
        if tenant is None:
            if user.role == "admin":
                raise ValidationError({"tenant": "Tenant not found."})
            raise ValidationError({"tenant": "Tenant not found for this organizer."})
        return tenant

    def _has_started(self, tournament: Tournament) -> bool:
        if tournament.status in {Tournament.Status.ONGOING, Tournament.Status.COMPLETED}:
            return True
        return bool(tournament.start_date and tournament.start_date <= timezone.now())

    def _can_manage_live(self, request_user, tournament: Tournament) -> bool:
        if not request_user or not request_user.is_authenticated:
            return False
        if request_user.role == "admin":
            return True
        return request_user.role == "organizer" and tournament.organizer_id == request_user.id

    def _ordered_matches(self, tournament: Tournament) -> list[Match]:
        self._sync_match_plan(tournament)
        return list(Match.objects.filter(tournament=tournament).order_by("match_number"))

    def _flow_snapshot(self, tournament: Tournament) -> dict:
        matches = self._ordered_matches(tournament)
        required_match_count = self._required_match_count(tournament)
        completed_matches = [m for m in matches if m.status == Match.Status.COMPLETED]
        in_progress_match = next((m for m in matches if m.status == Match.Status.IN_PROGRESS), None)
        lobby_match = next((m for m in matches if m.status == Match.Status.LOBBY), None)
        next_pending = next((m for m in matches if m.status == Match.Status.SCHEDULED), None)

        active_match = in_progress_match or lobby_match
        if tournament.status in {Tournament.Status.COMPLETED, Tournament.Status.CANCELLED}:
            flow_state = Tournament.FlowState.TOURNAMENT_COMPLETED
            status_message = "Tournament completed."
        elif tournament.flow_state == Tournament.FlowState.PAUSED:
            flow_state = Tournament.FlowState.PAUSED
            status_message = "Tournament paused. Teams are resting."
        elif active_match and active_match.status == Match.Status.IN_PROGRESS:
            flow_state = Tournament.FlowState.MATCH_LIVE
            status_message = "Match is live."
        elif completed_matches and next_pending:
            flow_state = Tournament.FlowState.NEXT_MATCH_PENDING
            status_message = "Next match starting soon."
        elif completed_matches:
            flow_state = Tournament.FlowState.MATCH_COMPLETED
            status_message = "Match completed."
        else:
            flow_state = Tournament.FlowState.NEXT_MATCH_PENDING
            status_message = "Waiting for first match to start."

        active_match = active_match or (completed_matches[-1] if completed_matches else (matches[0] if matches else None))
        active_match_number = int(active_match.match_number) if active_match else 1
        active_match_map = (
            active_match.map
            if active_match and active_match.map
            else get_round_robin_map_for_match_number(game=tournament.game, match_number=active_match_number)
        )

        next_match_number = int(next_pending.match_number) if next_pending else None
        next_match_map = (
            (next_pending.map if next_pending and next_pending.map else get_round_robin_map_for_match_number(game=tournament.game, match_number=next_match_number))
            if next_match_number
            else None
        )

        return {
            "flow_state": flow_state,
            "status_message": status_message,
            "required_match_count": required_match_count,
            "completed_matches": len(completed_matches),
            "active_match_number": active_match_number,
            "active_match_map": active_match_map,
            "active_match_status": active_match.status if active_match else Match.Status.SCHEDULED,
            "next_match_number": next_match_number,
            "next_match_map": next_match_map,
            "is_paused": flow_state == Tournament.FlowState.PAUSED,
            "match_plan": build_tournament_match_plan_rows(tournament),
        }

    def _sync_match_plan(self, tournament: Tournament) -> list[Match]:
        try:
            return sync_tournament_match_plan(tournament)
        except MatchPlanError as exc:
            raise ValidationError({"detail": str(exc)}) from exc

    def _required_match_count(self, tournament: Tournament) -> int:
        try:
            return get_required_match_count_for_game(tournament.game)
        except MatchPlanError as exc:
            raise ValidationError({"detail": str(exc)}) from exc

    def _validate_match_number(self, tournament: Tournament, match_number: int) -> int:
        required_count = self._required_match_count(tournament)
        if match_number < 1 or match_number > required_count:
            raise ValidationError(
                {"detail": f"match_number must be between 1 and {required_count} for {tournament.get_game_display()}."}
            )
        return required_count

    def _resolve_active_match(self, tournament: Tournament) -> Match | None:
        self._sync_match_plan(tournament)
        matches = list(Match.objects.filter(tournament=tournament).order_by("match_number"))
        if not matches:
            return None
        for status_value in (Match.Status.IN_PROGRESS, Match.Status.LOBBY):
            active = next((m for m in matches if m.status == status_value), None)
            if active is not None:
                return active
        completed = [m for m in matches if m.status == Match.Status.COMPLETED]
        if completed:
            return completed[-1]
        return matches[0]

    def _placement_points(self, placement: int | None) -> int:
        if placement is None:
            return 0
        if placement == 1:
            return 10
        if placement == 2:
            return 6
        if placement == 3:
            return 5
        if placement == 4:
            return 4
        if placement == 5:
            return 3
        if 6 <= placement <= 10:
            return 2
        if 11 <= placement <= 16:
            return 1
        return 0

    def _build_leaderboard(self, tournament: Tournament):
        filter_kwargs = {"team__match_results__match__tournament": tournament}
        rows = (
            Registration.objects.filter(
                tournament=tournament,
                approval_status=Registration.ApprovalStatus.APPROVED,
                payment_status=Registration.PaymentStatus.PAID,
            )
            .values("team_id", team_name=F("team__name"))
            .annotate(
                kills=Sum("team__match_results__kills", filter=Q(**filter_kwargs)),
                placement_points=Sum("team__match_results__placement_points", filter=Q(**filter_kwargs)),
                kill_points=Sum("team__match_results__kill_points", filter=Q(**filter_kwargs)),
                total_points=Sum("team__match_results__total_points", filter=Q(**filter_kwargs)),
            )
        )

        leaderboard = []
        for row in rows:
            leaderboard.append(
                {
                    "team_id": row["team_id"],
                    "team_name": row["team_name"],
                    "kills": row["kills"] or 0,
                    "placement": None,
                    "placement_points": row["placement_points"] or 0,
                    "kill_points": row["kill_points"] or 0,
                    "total_points": row["total_points"] or 0,
                    "change": "same",
                }
            )

        leaderboard.sort(key=lambda x: (x["total_points"], x["kills"]), reverse=True)

        for index, row in enumerate(leaderboard, start=1):
            row["rank"] = index

        return leaderboard

    def _position_prize_amount(self, tournament: Tournament, position: int) -> int:
        distribution = tournament.prize_distribution or {}
        value = distribution.get(str(position))
        if value is not None:
            try:
                return max(0, int(value))
            except (TypeError, ValueError):
                return 0

        # Fallback for legacy tournaments where explicit distribution wasn't configured.
        if position == 1:
            return max(0, int(tournament.prize_pool or 0))
        return 0

    def _team_recipients(self, tournament: Tournament, team: Team):
        members = list(
            team.members.select_related("user").order_by("joined_at")
        )
        users = [member.user for member in members]
        if not users:
            users = [team.captain]

        if tournament.team_size == Tournament.TeamSize.SOLO:
            # Solo payout should always credit a single player.
            return users[:1]

        return users

    def _distribute_prizes_for_match(self, *, tournament: Tournament, match: Match, triggered_by):
        existing = (
            PrizeDistribution.objects.filter(match=match)
            .prefetch_related("entries__user", "entries__team", "entries__transaction")
            .first()
        )
        if existing is not None:
            return existing

        leaderboard = self._build_leaderboard(tournament)
        top_rows = leaderboard[:3]
        if not top_rows:
            distribution = PrizeDistribution.objects.create(
                tournament=tournament,
                match=match,
                triggered_by=triggered_by if triggered_by and triggered_by.is_authenticated else None,
                status=PrizeDistribution.Status.CREDITED,
                total_distributed=0,
                summary={"positions": []},
                credited_at=timezone.now(),
            )
            return distribution

        team_ids = [row["team_id"] for row in top_rows]
        teams = {
            str(team.id): team
            for team in Team.objects.filter(id__in=team_ids).select_related("captain").prefetch_related("members__user")
        }

        distribution = PrizeDistribution.objects.create(
            tournament=tournament,
            match=match,
            triggered_by=triggered_by if triggered_by and triggered_by.is_authenticated else None,
            status=PrizeDistribution.Status.CREDITED,
            total_distributed=0,
            summary={"positions": []},
            credited_at=timezone.now(),
        )

        total_distributed = 0
        summary_positions: list[dict] = []

        for row in top_rows:
            position = int(row.get("rank") or 0)
            if position <= 0:
                continue

            position_prize = self._position_prize_amount(tournament, position)
            team = teams.get(str(row["team_id"]))
            if team is None:
                continue
            recipients = self._team_recipients(tournament, team)
            if not recipients:
                continue

            base_share = position_prize // len(recipients)
            remainder = position_prize % len(recipients)
            recipient_payload = []

            for index, recipient in enumerate(recipients):
                share = base_share + (1 if index < remainder else 0)
                if share <= 0:
                    continue

                locked_recipient = User.objects.select_for_update().get(id=recipient.id)
                try:
                    delta = credit_wallet(locked_recipient, amount=share, bucket="winning")
                except WalletError as exc:
                    logger.exception("Prize credit failed for user %s: %s", locked_recipient.id, exc)
                    continue

                payout_tx = Transaction.objects.create(
                    user=locked_recipient,
                    tournament=tournament,
                    type=Transaction.Type.PRIZE_PAYOUT,
                    status=Transaction.Status.SUCCESS,
                    amount=share,
                    description=(
                        f"Match #{match.match_number} prize credited for {tournament.title} (Position #{position})"
                    ),
                    external_reference=f"PRZ-{match.id.hex[:8].upper()}-{position}-{index + 1}",
                    metadata={
                        "distribution_id": str(distribution.id),
                        "match_id": str(match.id),
                        "team_id": str(team.id),
                        "position": position,
                        "bucket": "winning",
                        "winning_before": delta.bucket_before,
                        "winning_after": delta.bucket_after,
                        "wallet_before": delta.total_before,
                        "wallet_after": delta.total_after,
                    },
                )

                PrizeDistributionEntry.objects.create(
                    distribution=distribution,
                    user=locked_recipient,
                    team=team,
                    position=position,
                    amount=share,
                    transaction=payout_tx,
                )

                Notification.objects.create(
                    user=locked_recipient,
                    type=Notification.Kind.PRIZE,
                    category=Notification.Category.REWARD,
                    title="Prize Credited",
                    message=(
                        f"You finished #{position} in {tournament.title}. "
                        f"₹{share / 100:.2f} has been credited to your Winning Balance."
                    ),
                    action_url="/dashboard/wallet",
                    metadata={
                        "tournament_id": str(tournament.id),
                        "match_id": str(match.id),
                        "position": position,
                        "amount": share,
                    },
                )

                total_distributed += share
                recipient_payload.append(
                    {
                        "user_id": str(locked_recipient.id),
                        "username": locked_recipient.username,
                        "amount": share,
                    }
                )

            summary_positions.append(
                {
                    "position": position,
                    "team_id": str(team.id),
                    "team_name": team.name,
                    "team_size": tournament.team_size,
                    "position_prize": position_prize,
                    "total_points": row.get("total_points", 0),
                    "kills": row.get("kills", 0),
                    "placement_points": row.get("placement_points", 0),
                    "kill_points": row.get("kill_points", 0),
                    "recipients": recipient_payload,
                }
            )

        distribution.total_distributed = total_distributed
        distribution.summary = {"positions": summary_positions}
        distribution.save(update_fields=["total_distributed", "summary"])
        db_transaction.on_commit(
            lambda distribution_id=str(distribution.id): dispatch_winner_emails_by_distribution_id(distribution_id)
        )
        return distribution

    def _ensure_pre_start_lifecycle(self, tournament: Tournament):
        if self._has_started(tournament):
            raise ValidationError(
                {"detail": "Tournament already started. Pause/Delete is not allowed now."}
            )

    def _schedule_label(self, tournament: Tournament) -> str:
        if not tournament.start_date:
            return "Schedule will be announced soon."
        return timezone.localtime(tournament.start_date).strftime("%d %b %Y, %I:%M %p")

    def _is_tournament_owner_organizer(self, request_user, tournament: Tournament) -> bool:
        return bool(
            request_user
            and request_user.is_authenticated
            and request_user.role == User.Role.ORGANIZER
            and tournament.organizer_id == request_user.id
        )

    def _registered_teams_for_tournament(self, tournament: Tournament) -> list[Team]:
        team_ids = (
            Registration.objects.filter(tournament=tournament)
            .exclude(approval_status=Registration.ApprovalStatus.REJECTED)
            .exclude(payment_status=Registration.PaymentStatus.REFUNDED)
            .values_list("team_id", flat=True)
            .distinct()
        )
        return list(
            Team.objects.filter(id__in=team_ids)
            .select_related("captain")
            .prefetch_related("members__user")
            .order_by("name")
        )

    def _room_code_recipient_catalog(self, tournament: Tournament) -> dict:
        teams = self._registered_teams_for_tournament(tournament)
        team_entries: list[dict] = []
        solo_entries: list[dict] = []
        user_team_map: dict[str, Team] = {}

        for team in teams:
            members = [member.user for member in team.members.all() if member.user]
            if not members:
                members = [team.captain]

            # Solo mode: exactly one user should receive room code.
            if tournament.team_size == Tournament.TeamSize.SOLO:
                solo_user = members[0]
                user_team_map[str(solo_user.id)] = team
                solo_entries.append(
                    {
                        "user_id": str(solo_user.id),
                        "username": solo_user.username,
                        "email": solo_user.email,
                        "team_id": str(team.id),
                        "team_name": team.name,
                    }
                )

            captain_payload = {
                "user_id": str(team.captain.id),
                "username": team.captain.username,
                "email": team.captain.email,
            }
            players_payload = []
            seen_player_ids: set[str] = set()
            for user in members:
                user_id = str(user.id)
                if user_id in seen_player_ids:
                    continue
                seen_player_ids.add(user_id)
                user_team_map[user_id] = team
                players_payload.append(
                    {
                        "user_id": user_id,
                        "username": user.username,
                        "email": user.email,
                    }
                )
            team_entries.append(
                {
                    "team_id": str(team.id),
                    "team_name": team.name,
                    "captain": captain_payload,
                    "players": players_payload,
                }
            )

        return {
            "teams": team_entries,
            "solo_players": solo_entries,
            "user_team_map": user_team_map,
        }

    def _parse_uuid_list(self, raw_value, field_name: str) -> set[str]:
        if raw_value in (None, ""):
            return set()
        if not isinstance(raw_value, list):
            raise ValidationError({field_name: f"{field_name} must be an array of UUID strings."})
        values = {str(item).strip() for item in raw_value if str(item).strip()}
        return values

    def _resolve_room_code_recipients(
        self,
        *,
        tournament: Tournament,
        recipient_mode: str,
        selected_team_ids: set[str],
        selected_user_ids: set[str],
    ) -> list[dict]:
        catalog = self._room_code_recipient_catalog(tournament)
        team_entries = catalog["teams"]
        solo_entries = catalog["solo_players"]
        user_team_map: dict[str, Team] = catalog["user_team_map"]

        team_by_id = {entry["team_id"]: entry for entry in team_entries}
        all_captains = [entry["captain"] for entry in team_entries]
        all_players = [player for entry in team_entries for player in entry["players"]]
        all_solo_users = solo_entries

        is_solo_tournament = tournament.team_size == Tournament.TeamSize.SOLO
        team_modes = {
            RoomCodeEmailDispatch.RecipientMode.TEAM_CAPTAINS,
            RoomCodeEmailDispatch.RecipientMode.TEAM_PLAYERS,
            RoomCodeEmailDispatch.RecipientMode.SELECTED_TEAM_CAPTAINS,
            RoomCodeEmailDispatch.RecipientMode.SELECTED_TEAM_PLAYERS,
        }
        solo_modes = {
            RoomCodeEmailDispatch.RecipientMode.SOLO_PLAYERS,
            RoomCodeEmailDispatch.RecipientMode.SELECTED_SOLO_PLAYERS,
        }

        if is_solo_tournament and recipient_mode in team_modes:
            raise ValidationError({"recipient_mode": "Use solo recipient modes for solo tournaments."})
        if (not is_solo_tournament) and recipient_mode in solo_modes:
            raise ValidationError({"recipient_mode": "Use team recipient modes for duo/squad tournaments."})

        candidate_rows: list[dict] = []
        if recipient_mode == RoomCodeEmailDispatch.RecipientMode.TEAM_CAPTAINS:
            candidate_rows = all_captains
        elif recipient_mode == RoomCodeEmailDispatch.RecipientMode.TEAM_PLAYERS:
            candidate_rows = all_players
        elif recipient_mode == RoomCodeEmailDispatch.RecipientMode.SELECTED_TEAM_CAPTAINS:
            if selected_team_ids:
                invalid_team_ids = selected_team_ids - set(team_by_id.keys())
                if invalid_team_ids:
                    raise ValidationError({"selected_team_ids": "Some teams are not registered in this tournament."})
                candidate_rows = [team_by_id[team_id]["captain"] for team_id in selected_team_ids]
            elif selected_user_ids:
                captains_by_id = {item["user_id"]: item for item in all_captains}
                invalid_user_ids = selected_user_ids - set(captains_by_id.keys())
                if invalid_user_ids:
                    raise ValidationError({"selected_user_ids": "Some selected users are not registered team captains."})
                candidate_rows = [captains_by_id[user_id] for user_id in selected_user_ids]
            else:
                raise ValidationError(
                    {"detail": "Provide selected_team_ids or selected_user_ids for selected_team_captains mode."}
                )
        elif recipient_mode == RoomCodeEmailDispatch.RecipientMode.SELECTED_TEAM_PLAYERS:
            if selected_team_ids:
                invalid_team_ids = selected_team_ids - set(team_by_id.keys())
                if invalid_team_ids:
                    raise ValidationError({"selected_team_ids": "Some teams are not registered in this tournament."})
                for team_id in selected_team_ids:
                    candidate_rows.extend(team_by_id[team_id]["players"])
            elif selected_user_ids:
                players_by_id = {item["user_id"]: item for item in all_players}
                invalid_user_ids = selected_user_ids - set(players_by_id.keys())
                if invalid_user_ids:
                    raise ValidationError({"selected_user_ids": "Some selected users are not registered in this tournament."})
                candidate_rows = [players_by_id[user_id] for user_id in selected_user_ids]
            else:
                raise ValidationError(
                    {"detail": "Provide selected_team_ids or selected_user_ids for selected_team_players mode."}
                )
        elif recipient_mode == RoomCodeEmailDispatch.RecipientMode.SOLO_PLAYERS:
            candidate_rows = all_solo_users
        elif recipient_mode == RoomCodeEmailDispatch.RecipientMode.SELECTED_SOLO_PLAYERS:
            if not selected_user_ids:
                raise ValidationError({"selected_user_ids": "Provide selected_user_ids for selected_solo_players mode."})
            solo_by_id = {item["user_id"]: item for item in all_solo_users}
            invalid_user_ids = selected_user_ids - set(solo_by_id.keys())
            if invalid_user_ids:
                raise ValidationError({"selected_user_ids": "Some selected users are not registered solo players."})
            candidate_rows = [solo_by_id[user_id] for user_id in selected_user_ids]
        else:
            raise ValidationError({"recipient_mode": "Unsupported recipient mode."})

        deduped_recipients: list[dict] = []
        seen_user_ids: set[str] = set()
        candidate_user_ids: set[str] = set()
        for row in candidate_rows:
            candidate_user_ids.add(str(row["user_id"]))
        users = User.objects.filter(id__in=candidate_user_ids)
        users_by_id = {str(user.id): user for user in users}
        for row in candidate_rows:
            user_id = str(row["user_id"])
            if user_id in seen_user_ids:
                continue
            seen_user_ids.add(user_id)
            team = user_team_map.get(user_id)
            user = users_by_id.get(user_id)
            if user is None:
                continue
            deduped_recipients.append(
                {
                    "user": user,
                    "team": team,
                }
            )
        return deduped_recipients

    def _send_room_code_dispatch(
        self,
        *,
        tournament: Tournament,
        match: Match | None,
        match_number: int,
        room_code: str,
        room_password: str | None,
        instructions: str | None,
        custom_message: str | None,
        recipient_mode: str,
        selected_team_ids: set[str],
        selected_user_ids: set[str],
        force_resend: bool,
        actor,
    ) -> tuple[RoomCodeEmailDispatch, dict]:
        recipients = self._resolve_room_code_recipients(
            tournament=tournament,
            recipient_mode=recipient_mode,
            selected_team_ids=selected_team_ids,
            selected_user_ids=selected_user_ids,
        )
        if not recipients:
            raise ValidationError({"detail": "No eligible registered recipients found for the selected mode."})

        dispatch = RoomCodeEmailDispatch.objects.create(
            tournament=tournament,
            match=match,
            created_by=actor if actor and actor.is_authenticated else None,
            recipient_mode=recipient_mode,
            recipient_filters={
                "selected_team_ids": sorted(selected_team_ids),
                "selected_user_ids": sorted(selected_user_ids),
                "force_resend": bool(force_resend),
            },
            match_number=match_number,
            room_code=room_code,
            room_password=room_password,
            instructions=instructions,
            custom_message=custom_message,
            total_recipients=len(recipients),
            status=RoomCodeEmailDispatch.Status.FAILED,
        )

        game_label = tournament.get_game_display()
        match_start_at = match.scheduled_at if match and match.scheduled_at else tournament.start_date
        match_start_label = (
            timezone.localtime(match_start_at).strftime("%d %b %Y, %I:%M %p")
            if match_start_at
            else None
        )

        sent_count = 0
        failed_count = 0
        skipped_count = 0
        code_hash = hashlib.sha1(f"{room_code}|{room_password or ''}".encode("utf-8")).hexdigest()[:12]

        for recipient in recipients:
            user = recipient["user"]
            team = recipient["team"]
            email_to = (user.email or "").strip()
            if not email_to:
                failed_count += 1
                missing_email_placeholder = f"missing-{user.id}@invalid.local"
                RoomCodeEmailDelivery.objects.create(
                    dispatch=dispatch,
                    tournament=tournament,
                    match=match,
                    team=team,
                    recipient_user=user,
                    recipient_email=missing_email_placeholder,
                    recipient_username=user.username,
                    event_key=f"room-code:{dispatch.id}:{user.id}:no-email",
                    status=RoomCodeEmailDelivery.Status.FAILED,
                    attempt_count=1,
                    last_attempt_at=timezone.now(),
                    failed_at=timezone.now(),
                    error_message="Recipient has no email address.",
                )
                continue

            duplicate_sent_exists = RoomCodeEmailDelivery.objects.filter(
                tournament=tournament,
                recipient_user=user,
                recipient_email=email_to,
                dispatch__match_number=match_number,
                dispatch__room_code=room_code,
                dispatch__room_password=room_password,
                status=RoomCodeEmailDelivery.Status.SENT,
            ).exists()
            if duplicate_sent_exists and not force_resend:
                skipped_count += 1
                RoomCodeEmailDelivery.objects.create(
                    dispatch=dispatch,
                    tournament=tournament,
                    match=match,
                    team=team,
                    recipient_user=user,
                    recipient_email=email_to,
                    recipient_username=user.username,
                    event_key=f"room-code:{dispatch.id}:{user.id}:skip",
                    status=RoomCodeEmailDelivery.Status.SKIPPED,
                    attempt_count=0,
                    error_message="Skipped duplicate send. Use force_resend to send again.",
                    payload={"code_hash": code_hash},
                )
                continue

            ok = send_tournament_room_code_email(
                user=user,
                tournament=tournament,
                game_label=game_label,
                match_number=match_number,
                room_code=room_code,
                room_password=room_password,
                match_start_time=match_start_label,
                instructions=instructions,
                custom_message=custom_message,
            )
            now = timezone.now()
            RoomCodeEmailDelivery.objects.create(
                dispatch=dispatch,
                tournament=tournament,
                match=match,
                team=team,
                recipient_user=user,
                recipient_email=email_to,
                recipient_username=user.username,
                event_key=f"room-code:{dispatch.id}:{user.id}:{code_hash}",
                status=RoomCodeEmailDelivery.Status.SENT if ok else RoomCodeEmailDelivery.Status.FAILED,
                attempt_count=1,
                last_attempt_at=now,
                sent_at=now if ok else None,
                failed_at=None if ok else now,
                error_message=None if ok else "Email transport returned non-success status.",
                payload={"code_hash": code_hash},
            )
            if ok:
                sent_count += 1
            else:
                failed_count += 1

        dispatch.sent_count = sent_count
        dispatch.failed_count = failed_count
        if sent_count > 0 and failed_count == 0:
            dispatch.status = RoomCodeEmailDispatch.Status.SENT
        elif sent_count > 0 or skipped_count > 0:
            dispatch.status = RoomCodeEmailDispatch.Status.PARTIAL
        else:
            dispatch.status = RoomCodeEmailDispatch.Status.FAILED
        dispatch.sent_at = timezone.now()
        dispatch.save(update_fields=["sent_count", "failed_count", "status", "sent_at", "updated_at"])

        return dispatch, {
            "attempted": len(recipients),
            "sent": sent_count,
            "failed": failed_count,
            "skipped": skipped_count,
        }

    def _issue_refunds_for_cancellation(self, tournament: Tournament):
        registrations = list(
            Registration.objects.filter(
                tournament=tournament,
                payment_status=Registration.PaymentStatus.PAID,
            )
            .select_related("team__captain")
        )
        if not registrations:
            return

        # Batch check: fetch all already-refunded registration IDs in one query
        already_refunded_ids = set(
            Transaction.objects.filter(
                tournament=tournament,
                type=Transaction.Type.REFUND,
            )
            .values_list("metadata__registration_id", flat=True)
        )

        for registration in registrations:
            if str(registration.id) in already_refunded_ids:
                continue

            captain = registration.team.captain
            with db_transaction.atomic():
                organizer = User.objects.select_for_update().get(id=tournament.organizer_id)
                captain = User.objects.select_for_update().get(id=captain.id)
                if int(organizer.deposit_balance or 0) < tournament.entry_fee:
                    Transaction.objects.create(
                        user=captain,
                        tournament=tournament,
                        type=Transaction.Type.REFUND,
                        status=Transaction.Status.FAILED,
                        amount=tournament.entry_fee,
                        description=f"Refund failed for {tournament.title} (registration {registration.id})",
                        external_reference=f"RFN-FAILED-{registration.id.hex[:8].upper()}",
                        metadata={
                            "registration_id": str(registration.id),
                            "reason": "Organizer wallet has insufficient balance",
                        },
                    )
                    continue

                try:
                    organizer_delta = debit_wallet(organizer, amount=tournament.entry_fee, bucket="deposit")
                    captain_delta = credit_wallet(captain, amount=tournament.entry_fee, bucket="deposit")
                except WalletError:
                    continue

                Transaction.objects.create(
                    user=organizer,
                    tournament=tournament,
                    type=Transaction.Type.WALLET_DEBIT,
                    status=Transaction.Status.SUCCESS,
                    amount=tournament.entry_fee,
                    description=f"Organizer debit for cancellation refund: {tournament.title}",
                    metadata={
                        "registration_id": str(registration.id),
                        "wallet_before": organizer_delta.total_before,
                        "wallet_after": organizer_delta.total_after,
                    },
                )

                transaction = Transaction.objects.create(
                    user=captain,
                    tournament=tournament,
                    type=Transaction.Type.REFUND,
                    status=Transaction.Status.SUCCESS,
                    amount=tournament.entry_fee,
                    description=f"Refund initiated for {tournament.title} (registration {registration.id})",
                    external_reference=f"RFN-{registration.id.hex[:10].upper()}",
                    metadata={
                        "registration_id": str(registration.id),
                        "reason": "Tournament cancelled",
                        "wallet_before": captain_delta.total_before,
                        "wallet_after": captain_delta.total_after,
                    },
                )
                registration.payment_status = Registration.PaymentStatus.REFUNDED
                registration.save(update_fields=["payment_status"])

                send_refund_initiated_email(
                    user=captain,
                    tournament=tournament,
                    amount=tournament.entry_fee,
                    transaction_id=str(transaction.id),
                    reason="Tournament was cancelled.",
                )

    def perform_update(self, serializer):
        tournament: Tournament = serializer.instance
        validated_data = serializer.validated_data
        previous_status = tournament.status
        tenant = self._resolve_tenant_for_write(self.request, current_tenant=tournament.tenant)

        next_status = validated_data.get("status", tournament.status)
        requested_start_date = validated_data.get("start_date", tournament.start_date)
        start_date_was_provided = "start_date" in validated_data

        if (
            tournament.status == Tournament.Status.ONGOING
            and start_date_was_provided
            and requested_start_date != tournament.start_date
        ):
            raise ValidationError(
                {"detail": "Start time is locked while tournament is live and can only be changed after it ends."}
            )

        if next_status == Tournament.Status.ONGOING and tournament.status != Tournament.Status.ONGOING:
            serializer.save(
                start_date=timezone.now(),
                flow_state=Tournament.FlowState.NEXT_MATCH_PENDING,
                tenant=tenant,
            )
            return

        if next_status == Tournament.Status.ONGOING and tournament.status == Tournament.Status.ONGOING:
            serializer.save(
                start_date=tournament.start_date,
                flow_state=tournament.flow_state,
                tenant=tenant,
            )
            return

        updated_tournament: Tournament = serializer.save(tenant=tenant)
        if (
            previous_status != Tournament.Status.CANCELLED
            and updated_tournament.status == Tournament.Status.CANCELLED
        ):
            self._issue_refunds_for_cancellation(updated_tournament)
        if (
            previous_status != Tournament.Status.COMPLETED
            and updated_tournament.status == Tournament.Status.COMPLETED
        ):
            with db_transaction.atomic():
                locked_tournament = Tournament.objects.select_for_update().get(id=updated_tournament.id)
                match = (
                    Match.objects.select_for_update()
                    .filter(tournament=locked_tournament)
                    .order_by("-match_number")
                    .first()
                )
                if match is None:
                    match = Match.objects.create(
                        tournament=locked_tournament,
                        match_number=1,
                        round=1,
                        status=Match.Status.COMPLETED,
                        ended_at=timezone.now(),
                    )
                else:
                    update_fields = []
                    if match.status != Match.Status.COMPLETED:
                        match.status = Match.Status.COMPLETED
                        update_fields.append("status")
                    if not match.ended_at:
                        match.ended_at = timezone.now()
                        update_fields.append("ended_at")
                    if update_fields:
                        match.save(update_fields=update_fields)
                self._distribute_prizes_for_match(
                    tournament=locked_tournament,
                    match=match,
                    triggered_by=self.request.user,
                )
                locked_tournament.flow_state = Tournament.FlowState.TOURNAMENT_COMPLETED
                locked_tournament.last_match_completed_at = timezone.now()
                locked_tournament.save(update_fields=["flow_state", "last_match_completed_at", "updated_at"])

    def update(self, request, *args, **kwargs):
        tournament = self.get_object()
        requested_status = request.data.get("status")
        if requested_status in {Tournament.Status.DRAFT, Tournament.Status.CANCELLED}:
            self._ensure_pre_start_lifecycle(tournament)
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        tournament = self.get_object()
        requested_status = request.data.get("status")
        if requested_status in {Tournament.Status.DRAFT, Tournament.Status.CANCELLED}:
            self._ensure_pre_start_lifecycle(tournament)
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        tournament = self.get_object()
        self._ensure_pre_start_lifecycle(tournament)
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=["get"], permission_classes=[permissions.AllowAny])
    def live(self, _request):
        queryset = self.get_queryset().filter(status=Tournament.Status.ONGOING)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=["get"], permission_classes=[IsOrganizerOrAdmin], url_path="my")
    def my(self, request):
        queryset = self.queryset.filter(organizer=request.user)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny])
    def teams(self, request, pk=None):
        tournament = self.get_object()
        team_ids = (
            Registration.objects.filter(tournament=tournament)
            .exclude(approval_status=Registration.ApprovalStatus.REJECTED)
            .values_list("team_id", flat=True)
        )
        teams = Team.objects.filter(id__in=team_ids).select_related("captain")
        serializer = TeamSerializer(teams, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=["get", "post"], url_path="sponsors")
    def sponsors(self, request, pk=None):
        tournament = self.get_object()
        now = timezone.now()
        queryset = TournamentSponsorSlot.objects.filter(tournament=tournament).order_by("priority", "-created_at")

        if request.method == "GET":
            is_manager = self._can_manage_live(request.user, tournament)
            if not is_manager:
                queryset = queryset.filter(is_active=True).filter(
                    Q(starts_at__isnull=True) | Q(starts_at__lte=now),
                    Q(ends_at__isnull=True) | Q(ends_at__gt=now),
                )
            serializer = TournamentSponsorSlotSerializer(queryset[:100], many=True)
            return Response(serializer.data)

        if not self._can_manage_live(request.user, tournament):
            return Response({"detail": "Only organizer/admin can manage sponsor slots."}, status=status.HTTP_403_FORBIDDEN)

        serializer = TournamentSponsorSlotSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        slot = serializer.save(
            tournament=tournament,
            tenant=tournament.tenant,
            created_by=request.user,
        )
        return Response(TournamentSponsorSlotSerializer(slot).data, status=status.HTTP_201_CREATED)

    @action(
        detail=True,
        methods=["patch", "delete"],
        permission_classes=[permissions.IsAuthenticated],
        url_path=r"sponsors/(?P<slot_id>[^/.]+)",
    )
    def sponsor_slot_detail(self, request, pk=None, slot_id=None):
        tournament = self.get_object()
        if not self._can_manage_live(request.user, tournament):
            return Response({"detail": "Only organizer/admin can manage sponsor slots."}, status=status.HTTP_403_FORBIDDEN)

        slot = TournamentSponsorSlot.objects.filter(tournament=tournament, id=slot_id).first()
        if slot is None:
            return Response({"detail": "Sponsor slot not found."}, status=status.HTTP_404_NOT_FOUND)

        if request.method == "DELETE":
            slot.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)

        serializer = TournamentSponsorSlotSerializer(slot, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    @action(
        detail=True,
        methods=["post"],
        permission_classes=[permissions.AllowAny],
        url_path=r"sponsors/(?P<slot_id>[^/.]+)/impressions",
    )
    def sponsor_impression(self, request, pk=None, slot_id=None):
        tournament = self.get_object()
        slot = (
            TournamentSponsorSlot.objects.filter(tournament=tournament, id=slot_id, is_active=True)
            .only(
                "id",
                "tournament_id",
                "starts_at",
                "ends_at",
                "max_impressions",
                "impressions_count",
            )
            .first()
        )
        if slot is None:
            return Response({"detail": "Sponsor slot not found."}, status=status.HTTP_404_NOT_FOUND)
        if not _sponsor_slot_is_visible(slot):
            return Response({"detail": "Sponsor slot is not active for tracking."}, status=status.HTTP_400_BAD_REQUEST)

        payload = SponsorImpressionTrackSerializer(data=request.data or {})
        payload.is_valid(raise_exception=True)
        referrer = payload.validated_data.get("referrer") or str(request.headers.get("Referer") or "")[:255] or None
        now = timezone.now()
        bucket_hour = now.replace(minute=0, second=0, microsecond=0)
        fingerprint_hash = _build_sponsor_fingerprint(request, str(slot.id), bucket_hour)

        created = False
        with db_transaction.atomic():
            try:
                TournamentSponsorImpression.objects.create(
                    slot=slot,
                    tournament=tournament,
                    user=request.user if request.user.is_authenticated else None,
                    fingerprint_hash=fingerprint_hash,
                    bucket_hour=bucket_hour,
                    referrer=referrer,
                )
                created = True
            except IntegrityError:
                created = False

            if created:
                TournamentSponsorSlot.objects.filter(id=slot.id).update(impressions_count=F("impressions_count") + 1)

        return Response({"tracked": created}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=True, methods=["get", "patch"], permission_classes=[permissions.IsAuthenticated], url_path="branding-kit")
    def branding_kit(self, request, pk=None):
        tournament = self.get_object()
        if request.method == "GET":
            kit = TournamentBrandingKit.objects.filter(tournament=tournament).first()
            if kit is None:
                return Response(
                    {
                        "id": None,
                        "tournament_id": str(tournament.id),
                        "primary_color": "#f59e0b",
                        "secondary_color": "#0ea5e9",
                        "accent_color": "#22c55e",
                        "logo_url": None,
                        "header_text": None,
                        "footer_text": None,
                        "is_enabled": False,
                        "updated_by_id": None,
                        "updated_at": None,
                        "created_at": None,
                    }
                )
            return Response(TournamentBrandingKitSerializer(kit).data)

        if not self._can_manage_live(request.user, tournament):
            return Response({"detail": "Only organizer/admin can update branding."}, status=status.HTTP_403_FORBIDDEN)

        kit, _ = TournamentBrandingKit.objects.get_or_create(tournament=tournament)
        serializer = TournamentBrandingKitSerializer(kit, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        return Response(serializer.data)

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny], url_path="match-plan")
    def match_plan(self, request, pk=None):
        tournament = self.get_object()
        self._sync_match_plan(tournament)
        return Response(
            {
                "required_match_count": self._required_match_count(tournament),
                "map_rotation": get_map_rotation_for_game(tournament.game),
                "results": build_tournament_match_plan_rows(tournament),
            }
        )

    @action(detail=True, methods=["get", "post"], permission_classes=[permissions.AllowAny], url_path="matches/active")
    def active_match(self, request, pk=None):
        tournament = self.get_object()

        if request.method == "POST":
            if not self._can_manage_live(request.user, tournament):
                return Response(
                    {"detail": "Only the tournament organizer can set active match."},
                    status=status.HTTP_403_FORBIDDEN,
                )

            match_number_raw = request.data.get("match_number")
            try:
                match_number = int(match_number_raw)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"detail": "match_number must be an integer."}) from exc
            self._validate_match_number(tournament, match_number)

            with db_transaction.atomic():
                locked_tournament = Tournament.objects.select_for_update().get(id=tournament.id)
                match_plan_rows = self._ordered_matches(locked_tournament)
                selected_match = (
                    Match.objects.select_for_update()
                    .filter(tournament=locked_tournament, match_number=match_number)
                    .first()
                )
                if selected_match is None:
                    raise ValidationError({"detail": "Match not found for the selected match_number."})

                if locked_tournament.flow_state == Tournament.FlowState.PAUSED:
                    raise ValidationError({"detail": "Tournament is paused. Resume before selecting next match."})
                if selected_match.status != Match.Status.COMPLETED:
                    for prev in match_plan_rows:
                        if prev.match_number >= selected_match.match_number:
                            break
                        if prev.status != Match.Status.COMPLETED:
                            raise ValidationError(
                                {"detail": f"Match {prev.match_number} must be completed before selecting Match {selected_match.match_number}."}
                            )

                Match.objects.select_for_update().filter(
                    tournament=locked_tournament,
                    status__in=[Match.Status.LOBBY, Match.Status.IN_PROGRESS],
                ).exclude(id=selected_match.id).update(status=Match.Status.SCHEDULED)

                if selected_match.status == Match.Status.SCHEDULED:
                    selected_match.status = Match.Status.LOBBY
                    selected_match.save(update_fields=["status"])
                locked_tournament.flow_state = Tournament.FlowState.NEXT_MATCH_PENDING
                locked_tournament.save(update_fields=["flow_state", "updated_at"])

                tournament = locked_tournament

        snapshot = self._flow_snapshot(tournament)
        return Response(
            {
                **snapshot,
                "map_rotation": get_map_rotation_for_game(tournament.game),
            }
        )

    @action(detail=True, methods=["get", "post"], permission_classes=[permissions.AllowAny], url_path="matches/flow")
    def match_flow(self, request, pk=None):
        tournament = self.get_object()

        if request.method == "POST":
            if not self._can_manage_live(request.user, tournament):
                return Response(
                    {"detail": "Only the tournament organizer/admin can manage match flow."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            flow_action = str(request.data.get("action") or "").strip().lower()
            if flow_action not in {"pause", "resume", "start_next_match"}:
                raise ValidationError({"detail": "action must be one of: pause, resume, start_next_match."})

            with db_transaction.atomic():
                locked_tournament = Tournament.objects.select_for_update().get(id=tournament.id)
                matches = self._ordered_matches(locked_tournament)
                required_match_count = self._required_match_count(locked_tournament)
                completed_matches = [m for m in matches if m.status == Match.Status.COMPLETED]
                in_progress = next((m for m in matches if m.status == Match.Status.IN_PROGRESS), None)
                lobby = next((m for m in matches if m.status == Match.Status.LOBBY), None)
                next_pending = next((m for m in matches if m.status == Match.Status.SCHEDULED), None)

                if flow_action == "pause":
                    if locked_tournament.status in {Tournament.Status.COMPLETED, Tournament.Status.CANCELLED}:
                        raise ValidationError({"detail": "Tournament is already completed/cancelled."})
                    if next_pending is None:
                        raise ValidationError({"detail": "No next match to pause for."})
                    if not completed_matches:
                        raise ValidationError({"detail": "Pause is available after at least one match is completed."})
                    if in_progress is not None:
                        raise ValidationError({"detail": "Cannot pause while a match is live. Complete it first."})
                    locked_tournament.flow_state = Tournament.FlowState.PAUSED
                    locked_tournament.paused_at = timezone.now()
                    locked_tournament.save(update_fields=["flow_state", "paused_at", "updated_at"])

                elif flow_action == "resume":
                    if locked_tournament.flow_state != Tournament.FlowState.PAUSED:
                        raise ValidationError({"detail": "Tournament is not paused."})
                    locked_tournament.flow_state = Tournament.FlowState.NEXT_MATCH_PENDING
                    locked_tournament.resumed_at = timezone.now()
                    locked_tournament.save(update_fields=["flow_state", "resumed_at", "updated_at"])

                elif flow_action == "start_next_match":
                    if locked_tournament.status in {Tournament.Status.COMPLETED, Tournament.Status.CANCELLED}:
                        raise ValidationError({"detail": "Tournament is already completed/cancelled."})
                    if locked_tournament.flow_state == Tournament.FlowState.PAUSED:
                        raise ValidationError({"detail": "Tournament paused. Resume first, then start next match."})
                    if in_progress is not None:
                        raise ValidationError({"detail": f"Match {in_progress.match_number} is already live."})
                    if next_pending is None:
                        if len(completed_matches) >= required_match_count:
                            raise ValidationError({"detail": "All matches are already completed."})
                        raise ValidationError({"detail": "No pending match found to start."})
                    for previous in matches:
                        if previous.match_number >= next_pending.match_number:
                            break
                        if previous.status != Match.Status.COMPLETED:
                            raise ValidationError(
                                {"detail": f"Match {previous.match_number} must be completed before starting match {next_pending.match_number}."}
                            )

                    Match.objects.select_for_update().filter(
                        tournament=locked_tournament,
                        status=Match.Status.LOBBY,
                    ).update(status=Match.Status.SCHEDULED)

                    next_pending.status = Match.Status.IN_PROGRESS
                    next_pending.started_at = next_pending.started_at or timezone.now()
                    next_pending.save(update_fields=["status", "started_at"])

                    if locked_tournament.status in {Tournament.Status.OPEN, Tournament.Status.DRAFT}:
                        locked_tournament.status = Tournament.Status.ONGOING
                        locked_tournament.start_date = locked_tournament.start_date or timezone.now()
                    locked_tournament.flow_state = Tournament.FlowState.MATCH_LIVE
                    locked_tournament.resumed_at = timezone.now()
                    locked_tournament.save(update_fields=["status", "start_date", "flow_state", "resumed_at", "updated_at"])

                tournament = locked_tournament

        snapshot = self._flow_snapshot(tournament)
        return Response(
            {
                **snapshot,
                "paused_at": tournament.paused_at.isoformat() if tournament.paused_at else None,
                "resumed_at": tournament.resumed_at.isoformat() if tournament.resumed_at else None,
                "last_match_completed_at": (
                    tournament.last_match_completed_at.isoformat() if tournament.last_match_completed_at else None
                ),
            }
        )

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny])
    def leaderboard(self, request, pk=None):
        tournament = self.get_object()
        leaderboard = get_tournament_leaderboard_rows(tournament.id)
        if not leaderboard:
            leaderboard = self._build_leaderboard(tournament)
        serializer = LeaderboardEntrySerializer(leaderboard, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny], url_path="matches/upcoming")
    def upcoming_matches(self, request, pk=None):
        tournament = self.get_object()
        limit_raw = request.query_params.get("limit", "10")
        try:
            limit = min(100, max(1, int(limit_raw)))
        except (TypeError, ValueError) as exc:
            raise ValidationError({"detail": "limit must be a positive integer."}) from exc

        heap = get_upcoming_match_heap(tournament_id=tournament.id, limit=limit)
        ordered_schedules = []
        while heap and len(ordered_schedules) < limit:
            ordered_schedules.append(heapq.heappop(heap)[2])

        return Response(
            {
                "next_match": MatchScheduleSerializer(ordered_schedules[0]).data if ordered_schedules else None,
                "results": MatchScheduleSerializer(ordered_schedules, many=True).data,
            }
        )

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny], url_path="matches/live")
    def live_matches(self, request, pk=None):
        tournament = self.get_object()
        queryset = (
            MatchSchedule.objects.select_related("match")
            .filter(
                tournament=tournament,
                match__status__in=[Match.Status.LOBBY, Match.Status.IN_PROGRESS],
            )
            .order_by("scheduled_at", "match__match_number")
        )
        return Response(MatchScheduleSerializer(queryset, many=True).data)

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny], url_path="matches/overdue")
    def overdue_matches(self, request, pk=None):
        tournament = self.get_object()
        now = timezone.now()
        queryset = (
            MatchSchedule.objects.select_related("match")
            .filter(
                tournament=tournament,
                scheduled_at__lt=now,
                match__status__in=[Match.Status.SCHEDULED, Match.Status.LOBBY],
            )
            .order_by("scheduled_at", "match__match_number")
        )
        return Response(MatchScheduleSerializer(queryset, many=True).data)

    @action(detail=True, methods=["get"], permission_classes=[IsOrganizerOrAdmin], url_path="matches/conflicts")
    def match_schedule_conflicts(self, request, pk=None):
        tournament = self.get_object()
        if request.user.role == "organizer" and tournament.organizer_id != request.user.id:
            return Response(
                {"detail": "Only the tournament organizer can inspect match schedule conflicts."},
                status=status.HTTP_403_FORBIDDEN,
            )

        conflicts = detect_tournament_schedule_conflicts(tournament_id=tournament.id)
        return Response(
            {
                "count": len(conflicts),
                "results": [
                    {
                        "left_schedule_id": conflict.left_schedule_id,
                        "left_match_number": conflict.left_match_number,
                        "right_schedule_id": conflict.right_schedule_id,
                        "right_match_number": conflict.right_match_number,
                        "starts_at": conflict.starts_at,
                    }
                    for conflict in conflicts
                ],
            }
        )

    @action(detail=True, methods=["get", "post"], permission_classes=[permissions.AllowAny], url_path="kill-feed")
    def kill_feed(self, request, pk=None):
        tournament = self.get_object()

        if request.method == "GET":
            queryset = tournament.kill_feed_events.select_related("attacker_team").all()[:30]
            return Response(KillFeedEventSerializer(queryset, many=True).data)

        if not self._can_manage_live(request.user, tournament):
            return Response(
                {"detail": "Only the tournament organizer can update kill feed."},
                status=status.HTTP_403_FORBIDDEN,
            )

        attacker_team_id = request.data.get("attacker_team_id")
        victim_team_name = str(request.data.get("victim_team_name") or "").strip()
        kills = request.data.get("kills", 1)

        if not attacker_team_id:
            raise ValidationError({"detail": "attacker_team_id is required."})
        if not victim_team_name:
            raise ValidationError({"detail": "victim_team_name is required."})

        try:
            kills_value = int(kills)
        except (TypeError, ValueError) as exc:
            raise ValidationError({"detail": "kills must be an integer >= 1."}) from exc

        if kills_value < 1:
            raise ValidationError({"detail": "kills must be >= 1."})

        team_registration = Registration.objects.select_related("team").filter(
            tournament=tournament,
            team_id=attacker_team_id,
        ).first()
        if not team_registration:
            raise ValidationError({"detail": "attacker_team_id is not registered in this tournament."})

        attacker_team = team_registration.team
        kill_suffix = "kill" if kills_value == 1 else "kills"
        message = f"{attacker_team.name} eliminated {victim_team_name} (+{kills_value} {kill_suffix})"

        event = KillFeedEvent.objects.create(
            tournament=tournament,
            attacker_team=attacker_team,
            victim_team_name=victim_team_name,
            kills=kills_value,
            message=message,
            created_by=request.user,
        )

        return Response(KillFeedEventSerializer(event).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["get", "post"], permission_classes=[IsOrganizerOrAdmin], url_path="live-control")
    def live_control(self, request, pk=None):
        tournament = self.get_object()
        if not self._can_manage_live(request.user, tournament):
            return Response(
                {"detail": "Only the tournament organizer can update live standings."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if request.method == "GET":
            match_number_raw = request.query_params.get("match_number", "1")
            try:
                match_number = int(match_number_raw)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"detail": "match_number must be a positive integer."}) from exc
            required_match_count = self._validate_match_number(tournament, match_number)
            self._sync_match_plan(tournament)

            registrations = Registration.objects.filter(tournament=tournament).select_related("team").order_by("team__name")
            match = Match.objects.filter(tournament=tournament, match_number=match_number).first()
            result_map = {}
            if match:
                result_map = {str(result.team_id): result for result in MatchResult.objects.filter(match=match)}

            entries = []
            for registration in registrations:
                team = registration.team
                result = result_map.get(str(team.id))
                entries.append(
                    {
                        "team_id": str(team.id),
                        "team_name": team.name,
                        "placement": result.placement if result else None,
                        "kills": result.kills if result else 0,
                        "placement_points": result.placement_points if result else 0,
                        "kill_points": result.kill_points if result else 0,
                        "total_points": result.total_points if result else 0,
                    }
                )

            flow_snapshot = self._flow_snapshot(tournament)
            return Response(
                {
                    "match_number": match_number,
                    "required_match_count": required_match_count,
                    "map_rotation": get_map_rotation_for_game(tournament.game),
                    "current_match_map": (
                        (match.map if match and match.map else get_round_robin_map_for_match_number(
                            game=tournament.game,
                            match_number=match_number,
                        ))
                    ),
                    "match_plan": build_tournament_match_plan_rows(tournament),
                    "flow_state": flow_snapshot["flow_state"],
                    "status_message": flow_snapshot["status_message"],
                    "next_match_number": flow_snapshot["next_match_number"],
                    "next_match_map": flow_snapshot["next_match_map"],
                    "is_paused": flow_snapshot["is_paused"],
                    "entries": entries,
                    "scoring": {
                        "kill_points_per_kill": 1,
                        "placement": {
                            "1": 10,
                            "2": 6,
                            "3": 5,
                            "4": 4,
                            "5": 3,
                            "6-10": 2,
                            "11-16": 1,
                        },
                    },
                }
            )

        entries = request.data.get("entries")
        if not isinstance(entries, list) or len(entries) == 0:
            raise ValidationError({"detail": "entries must be a non-empty list."})

        match_number_raw = request.data.get("match_number", 1)
        try:
            match_number = int(match_number_raw)
        except (TypeError, ValueError) as exc:
            raise ValidationError({"detail": "match_number must be a positive integer."}) from exc
        required_match_count = self._validate_match_number(tournament, match_number)
        self._sync_match_plan(tournament)

        valid_team_ids = set(Registration.objects.filter(tournament=tournament).values_list("team_id", flat=True))
        valid_team_id_map = {str(value): value for value in valid_team_ids}
        parsed_entries_by_team_id: dict[str, dict] = {}

        for entry in entries:
            if not isinstance(entry, dict):
                raise ValidationError({"detail": "each entry must be an object."})

            team_id_str = str(entry.get("team_id") or "").strip()
            if not team_id_str:
                raise ValidationError({"detail": "team_id is required for each entry."})

            if team_id_str in parsed_entries_by_team_id:
                raise ValidationError({"detail": f"Duplicate team entry submitted for {team_id_str}."})

            team_id = valid_team_id_map.get(team_id_str)
            if team_id is None:
                raise ValidationError({"detail": f"Team {team_id_str} is not registered in this tournament."})

            placement_raw = entry.get("placement")
            placement_value = None
            if placement_raw not in (None, ""):
                try:
                    placement_value = int(placement_raw)
                except (TypeError, ValueError) as exc:
                    raise ValidationError({"detail": "placement must be an integer or null."}) from exc
                if placement_value < 1:
                    raise ValidationError({"detail": "placement must be >= 1."})

            kills_raw = entry.get("kills", 0)
            try:
                kills_value = int(kills_raw)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"detail": "kills must be an integer >= 0."}) from exc
            if kills_value < 0:
                raise ValidationError({"detail": "kills must be >= 0."})

            placement_points = self._placement_points(placement_value)
            kill_points = kills_value
            total_points = placement_points + kill_points

            parsed_entries_by_team_id[team_id_str] = {
                "team_id": team_id,
                "placement": placement_value,
                "kills": kills_value,
                "placement_points": placement_points,
                "kill_points": kill_points,
                "total_points": total_points,
            }

        parsed_entries = list(parsed_entries_by_team_id.values())
        submitted_team_ids = [row["team_id"] for row in parsed_entries]
        team_name_map = {
            str(team_id): name
            for team_id, name in Team.objects.filter(id__in=submitted_team_ids).values_list("id", "name")
        }

        with db_transaction.atomic():
            locked_tournament = Tournament.objects.select_for_update().get(id=tournament.id)
            match = Match.objects.select_for_update().filter(tournament=locked_tournament, match_number=match_number).first()
            if match is None:
                raise ValidationError({"detail": "Configured tournament match is missing. Please refresh and retry."})
            if locked_tournament.flow_state == Tournament.FlowState.PAUSED and match.status != Match.Status.COMPLETED:
                raise ValidationError({"detail": "Tournament is paused. Resume/start next match before submitting scores."})

            previous_matches = Match.objects.filter(
                tournament=locked_tournament,
                match_number__lt=match_number,
            )
            if previous_matches.exclude(status=Match.Status.COMPLETED).exists():
                raise ValidationError({"detail": "Previous match must be completed before submitting this match score."})

            if match.status in {Match.Status.SCHEDULED, Match.Status.LOBBY}:
                match.status = Match.Status.IN_PROGRESS
                match.started_at = match.started_at or timezone.now()
                match.save(update_fields=["status", "started_at"])
                locked_tournament.flow_state = Tournament.FlowState.MATCH_LIVE
                if locked_tournament.status in {Tournament.Status.OPEN, Tournament.Status.DRAFT}:
                    locked_tournament.status = Tournament.Status.ONGOING
                    locked_tournament.start_date = timezone.now()
                    locked_tournament.save(
                        update_fields=["status", "start_date", "flow_state", "updated_at"]
                    )
                else:
                    locked_tournament.save(update_fields=["flow_state", "updated_at"])

            result_objects = [
                MatchResult(
                    match=match,
                    team_id=row["team_id"],
                    placement=row["placement"],
                    kills=row["kills"],
                    placement_points=row["placement_points"],
                    kill_points=row["kill_points"],
                    total_points=row["total_points"],
                )
                for row in parsed_entries
            ]
            MatchResult.objects.bulk_create(
                result_objects,
                update_conflicts=True,
                unique_fields=["match", "team"],
                update_fields=["placement", "kills", "placement_points", "kill_points", "total_points"],
            )

            current_version = (
                ScoreEvent.objects.filter(tournament=locked_tournament, match=match)
                .aggregate(max_version=Max("version"))
                .get("max_version")
                or 0
            )
            next_version = int(current_version) + 1

            ScoreEvent.objects.bulk_create(
                [
                    ScoreEvent(
                        tournament=locked_tournament,
                        match=match,
                        team_id=row["team_id"],
                        placement=row["placement"],
                        kills=row["kills"],
                        placement_points=row["placement_points"],
                        kill_points=row["kill_points"],
                        total_points=row["total_points"],
                        version=next_version,
                        created_by=request.user,
                    )
                    for row in parsed_entries
                ]
            )

            tournament = locked_tournament

        mark_completed = request.data.get("mark_completed")
        prize_distribution = None
        if isinstance(mark_completed, bool) and mark_completed:
            if match.status != Match.Status.COMPLETED:
                match.status = Match.Status.COMPLETED
                if not match.ended_at:
                    match.ended_at = timezone.now()
                match.save(update_fields=["status", "ended_at"])

            with db_transaction.atomic():
                locked_match = Match.objects.select_for_update().get(id=match.id)
                locked_tournament = Tournament.objects.select_for_update().get(id=tournament.id)
                locked_tournament.last_match_completed_at = timezone.now()

                remaining_pending = Match.objects.filter(
                    tournament=locked_tournament,
                    status__in=[Match.Status.SCHEDULED, Match.Status.LOBBY, Match.Status.IN_PROGRESS],
                ).exclude(id=locked_match.id).exists()

                if not remaining_pending and match_number == required_match_count:
                    locked_tournament.status = Tournament.Status.COMPLETED
                    locked_tournament.flow_state = Tournament.FlowState.TOURNAMENT_COMPLETED
                    prize_distribution = self._distribute_prizes_for_match(
                        tournament=locked_tournament,
                        match=locked_match,
                        triggered_by=request.user,
                    )
                else:
                    locked_tournament.flow_state = Tournament.FlowState.MATCH_COMPLETED

                locked_tournament.save(
                    update_fields=["status", "flow_state", "last_match_completed_at", "updated_at"]
                )
                tournament = locked_tournament

        def _after_commit_scoring_pipeline() -> None:
            update_team_scores_bulk(
                tournament_id=str(tournament.id),
                entries=[
                    {
                        "team_id": str(row["team_id"]),
                        "team_name": team_name_map.get(str(row["team_id"]), "Unknown"),
                        "kills": int(row["kills"] or 0),
                        "placement_pts": int(row["placement_points"] or 0),
                        "kill_pts": int(row["kill_points"] or 0),
                        "total_pts": int(row["total_points"] or 0),
                    }
                    for row in parsed_entries
                ],
            )
            push_leaderboard_delta.apply_async((str(tournament.id),), countdown=0)
            queue_tournament_leaderboard_snapshot_refresh(tournament.id, countdown=0)

        db_transaction.on_commit(_after_commit_scoring_pipeline)
        observe_event(
            "match_scores_submitted",
            tournament_id=str(tournament.id),
            match_id=str(match.id),
            score_version=int(next_version),
            submitted_entries=len(parsed_entries),
            marked_completed=bool(isinstance(mark_completed, bool) and mark_completed),
            actor_user_id=str(request.user.id),
        )

        leaderboard = get_tournament_leaderboard_rows(tournament.id)
        if not leaderboard:
            leaderboard = self._build_leaderboard(tournament)
        flow_snapshot = self._flow_snapshot(tournament)
        return Response(
            {
                "ok": True,
                "match_number": match_number,
                "required_match_count": required_match_count,
                "map_rotation": get_map_rotation_for_game(tournament.game),
                "current_match_map": (
                    match.map
                    if match.map
                    else get_round_robin_map_for_match_number(
                        game=tournament.game,
                        match_number=match_number,
                    )
                ),
                "match_plan": build_tournament_match_plan_rows(tournament),
                "flow_state": flow_snapshot["flow_state"],
                "status_message": flow_snapshot["status_message"],
                "score_version": next_version,
                "leaderboard": LeaderboardEntrySerializer(leaderboard, many=True).data,
                "prize_distribution": (
                    PrizeDistributionSerializer(prize_distribution).data
                    if prize_distribution is not None
                    else None
                ),
            }
        )

    @action(detail=True, methods=["get"], permission_classes=[IsOrganizerOrAdmin], url_path="score-events")
    def score_events(self, request, pk=None):
        tournament = self.get_object()
        if not self._can_manage_live(request.user, tournament):
            return Response(
                {"detail": "Only the tournament organizer can view score events."},
                status=status.HTTP_403_FORBIDDEN,
            )

        match_number_raw = request.query_params.get("match_number")
        version_raw = request.query_params.get("version")
        limit_raw = request.query_params.get("limit", "200")

        queryset = ScoreEvent.objects.filter(tournament=tournament).select_related("team")

        if match_number_raw not in (None, ""):
            try:
                match_number = int(match_number_raw)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"detail": "match_number must be an integer."}) from exc
            queryset = queryset.filter(match__match_number=match_number)

        if version_raw not in (None, ""):
            try:
                version = int(version_raw)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"detail": "version must be an integer."}) from exc
            queryset = queryset.filter(version=version)

        try:
            limit = int(limit_raw)
        except (TypeError, ValueError) as exc:
            raise ValidationError({"detail": "limit must be an integer."}) from exc
        limit = min(500, max(1, limit))

        events = queryset.order_by("-created_at")[:limit]
        return Response(
            {
                "count": len(events),
                "results": ScoreEventSerializer(events, many=True).data,
            }
        )

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[IsOrganizerOrAdmin],
        url_path="room-code-emails/recipients",
    )
    def room_code_email_recipients(self, request, pk=None):
        tournament = self.get_object()
        if not self._is_tournament_owner_organizer(request.user, tournament):
            return Response(
                {"detail": "Only the tournament organizer can access room code email recipients."},
                status=status.HTTP_403_FORBIDDEN,
            )
        catalog = self._room_code_recipient_catalog(tournament)
        teams = catalog["teams"]
        solo_players = catalog["solo_players"]
        return Response(
            {
                "team_size": tournament.team_size,
                "recipient_modes": {
                    "team": [
                        RoomCodeEmailDispatch.RecipientMode.TEAM_CAPTAINS,
                        RoomCodeEmailDispatch.RecipientMode.TEAM_PLAYERS,
                        RoomCodeEmailDispatch.RecipientMode.SELECTED_TEAM_CAPTAINS,
                        RoomCodeEmailDispatch.RecipientMode.SELECTED_TEAM_PLAYERS,
                    ],
                    "solo": [
                        RoomCodeEmailDispatch.RecipientMode.SOLO_PLAYERS,
                        RoomCodeEmailDispatch.RecipientMode.SELECTED_SOLO_PLAYERS,
                    ],
                },
                "teams": teams,
                "solo_players": solo_players,
                "summary": {
                    "team_count": len(teams),
                    "captain_count": len(teams),
                    "team_player_count": len({player["user_id"] for team in teams for player in team["players"]}),
                    "solo_player_count": len({entry["user_id"] for entry in solo_players}),
                },
            }
        )

    @action(
        detail=True,
        methods=["get", "post"],
        permission_classes=[IsOrganizerOrAdmin],
        url_path="room-code-emails",
    )
    def room_code_emails(self, request, pk=None):
        tournament = self.get_object()
        if not self._is_tournament_owner_organizer(request.user, tournament):
            return Response(
                {"detail": "Only the tournament organizer can send room code emails."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if request.method == "GET":
            match_number_raw = str(request.query_params.get("match_number") or "").strip()
            queryset = RoomCodeEmailDispatch.objects.filter(tournament=tournament).select_related(
                "match",
                "created_by",
            )
            if match_number_raw:
                try:
                    match_number = int(match_number_raw)
                except (TypeError, ValueError) as exc:
                    raise ValidationError({"detail": "match_number must be an integer."}) from exc
                queryset = queryset.filter(match_number=match_number)

            logs = list(queryset.order_by("-created_at")[:100])
            return Response(
                {
                    "count": len(logs),
                    "results": RoomCodeEmailDispatchSerializer(logs, many=True).data,
                }
            )

        room_code = str(request.data.get("room_code") or "").strip()
        if not room_code:
            raise ValidationError({"room_code": "room_code is required."})

        match_number_raw = request.data.get("match_number")
        try:
            match_number = int(match_number_raw)
        except (TypeError, ValueError) as exc:
            raise ValidationError({"match_number": "match_number must be an integer."}) from exc
        self._validate_match_number(tournament, match_number)
        self._sync_match_plan(tournament)
        match = Match.objects.filter(tournament=tournament, match_number=match_number).first()

        room_password = str(request.data.get("room_password") or "").strip() or None
        instructions = str(request.data.get("instructions") or "").strip() or None
        custom_message = str(request.data.get("custom_message") or "").strip() or None
        recipient_mode = str(request.data.get("recipient_mode") or "").strip()
        if recipient_mode not in RoomCodeEmailDispatch.RecipientMode.values:
            raise ValidationError(
                {
                    "recipient_mode": (
                        "recipient_mode must be one of: "
                        f"{', '.join(RoomCodeEmailDispatch.RecipientMode.values)}."
                    )
                }
            )

        selected_team_ids = self._parse_uuid_list(request.data.get("selected_team_ids"), "selected_team_ids")
        selected_user_ids = self._parse_uuid_list(request.data.get("selected_user_ids"), "selected_user_ids")
        force_resend = bool(request.data.get("force_resend", False))

        dispatch, stats = self._send_room_code_dispatch(
            tournament=tournament,
            match=match,
            match_number=match_number,
            room_code=room_code,
            room_password=room_password,
            instructions=instructions,
            custom_message=custom_message,
            recipient_mode=recipient_mode,
            selected_team_ids=selected_team_ids,
            selected_user_ids=selected_user_ids,
            force_resend=force_resend,
            actor=request.user,
        )
        return Response(
            {
                "detail": "Room code email dispatch completed.",
                "dispatch": RoomCodeEmailDispatchSerializer(dispatch).data,
                **stats,
            }
        )

    @action(
        detail=True,
        methods=["post"],
        permission_classes=[IsOrganizerOrAdmin],
        url_path="room-code-emails/resend",
    )
    def resend_room_code_emails(self, request, pk=None):
        tournament = self.get_object()
        if not self._is_tournament_owner_organizer(request.user, tournament):
            return Response(
                {"detail": "Only the tournament organizer can resend room code emails."},
                status=status.HTTP_403_FORBIDDEN,
            )

        dispatch_id = str(request.data.get("dispatch_id") or "").strip()
        if not dispatch_id:
            raise ValidationError({"dispatch_id": "dispatch_id is required."})
        source_dispatch = (
            RoomCodeEmailDispatch.objects.filter(id=dispatch_id, tournament=tournament)
            .select_related("match")
            .first()
        )
        if source_dispatch is None:
            return Response({"detail": "Room code dispatch not found."}, status=status.HTTP_404_NOT_FOUND)

        filters = source_dispatch.recipient_filters if isinstance(source_dispatch.recipient_filters, dict) else {}
        selected_team_ids = set(str(item).strip() for item in filters.get("selected_team_ids", []) if str(item).strip())
        selected_user_ids = set(str(item).strip() for item in filters.get("selected_user_ids", []) if str(item).strip())
        force_resend = bool(request.data.get("force_resend", True))

        dispatch, stats = self._send_room_code_dispatch(
            tournament=tournament,
            match=source_dispatch.match,
            match_number=int(source_dispatch.match_number),
            room_code=source_dispatch.room_code,
            room_password=source_dispatch.room_password,
            instructions=source_dispatch.instructions,
            custom_message=source_dispatch.custom_message,
            recipient_mode=source_dispatch.recipient_mode,
            selected_team_ids=selected_team_ids,
            selected_user_ids=selected_user_ids,
            force_resend=force_resend,
            actor=request.user,
        )
        return Response(
            {
                "detail": "Room code email resend completed.",
                "source_dispatch_id": str(source_dispatch.id),
                "dispatch": RoomCodeEmailDispatchSerializer(dispatch).data,
                **stats,
            }
        )

    @action(detail=True, methods=["get"], permission_classes=[permissions.AllowAny], url_path="prize-distribution")
    def prize_distribution(self, _request, pk=None):
        tournament = self.get_object()
        distribution = (
            PrizeDistribution.objects.filter(tournament=tournament)
            .select_related("tournament", "match", "triggered_by")
            .prefetch_related("entries__user", "entries__team", "entries__transaction")
            .order_by("-created_at")
            .first()
        )
        if distribution is None:
            return Response({"detail": "Prize distribution not available yet."}, status=status.HTTP_404_NOT_FOUND)
        return Response(PrizeDistributionSerializer(distribution).data)

    @action(detail=True, methods=["get"], permission_classes=[permissions.IsAuthenticated], url_path="winner-emails")
    def winner_emails(self, request, pk=None):
        tournament = self.get_object()
        if not self._can_manage_live(request.user, tournament):
            return Response({"detail": "Only tournament organizer/admin can access winner email logs."}, status=status.HTTP_403_FORBIDDEN)

        distribution_id = str(request.query_params.get("distribution_id") or "").strip()
        queryset = WinnerEmailDeliveryLog.objects.filter(tournament=tournament).select_related(
            "user",
            "distribution",
            "distribution_entry",
        )
        if distribution_id:
            queryset = queryset.filter(distribution_id=distribution_id)

        logs = list(queryset.order_by("-created_at")[:300])
        return Response(
            {
                "count": len(logs),
                "results": WinnerEmailDeliveryLogSerializer(logs, many=True).data,
            }
        )

    @action(detail=True, methods=["post"], permission_classes=[permissions.IsAuthenticated], url_path="winner-emails/resend")
    def resend_winner_emails(self, request, pk=None):
        tournament = self.get_object()
        if not self._can_manage_live(request.user, tournament):
            return Response({"detail": "Only tournament organizer/admin can resend winner emails."}, status=status.HTTP_403_FORBIDDEN)

        distribution_id = str(request.data.get("distribution_id") or "").strip()
        log_ids_raw = request.data.get("log_ids") or []
        only_failed = bool(request.data.get("only_failed", False))
        force_resend = bool(request.data.get("force_resend", True))

        if not distribution_id and not log_ids_raw:
            return Response(
                {"detail": "Provide distribution_id or log_ids to resend winner emails."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        target_log_ids: set[str] = set()
        if log_ids_raw:
            if not isinstance(log_ids_raw, list):
                return Response({"detail": "log_ids must be an array of UUID strings."}, status=status.HTTP_400_BAD_REQUEST)
            target_log_ids = {str(item).strip() for item in log_ids_raw if str(item).strip()}
            if not target_log_ids:
                return Response({"detail": "log_ids cannot be empty."}, status=status.HTTP_400_BAD_REQUEST)

        if not distribution_id and target_log_ids:
            candidate_distribution = (
                WinnerEmailDeliveryLog.objects.filter(
                    tournament=tournament,
                    id__in=target_log_ids,
                )
                .values_list("distribution_id", flat=True)
                .first()
            )
            if candidate_distribution:
                distribution_id = str(candidate_distribution)

        if not distribution_id:
            return Response({"detail": "Unable to resolve distribution_id for provided log_ids."}, status=status.HTTP_400_BAD_REQUEST)

        stats = dispatch_winner_emails_by_distribution_id(
            distribution_id,
            force_resend=force_resend,
            only_failed=only_failed,
            target_log_ids=target_log_ids or None,
        )
        return Response(
            {
                "detail": "Winner email resend completed.",
                "distribution_id": distribution_id,
                "attempted": stats.attempted,
                "sent": stats.sent,
                "failed": stats.failed,
                "skipped": stats.skipped,
            }
        )


def refresh_tournament_slot_counts():
    # Utility kept for future cron/task integration.
    for tournament in Tournament.objects.all().iterator():
        filled = (
            Registration.objects.filter(tournament=tournament)
            .exclude(approval_status=Registration.ApprovalStatus.REJECTED)
            .count()
        )
        if tournament.filled_slots != filled:
            tournament.filled_slots = filled
            tournament.save(update_fields=["filled_slots", "updated_at"])


def mark_overdue_tournaments():
    # Utility kept for future management command integration.
    now = timezone.now()
    Tournament.objects.filter(status=Tournament.Status.OPEN, start_date__lt=now).update(status=Tournament.Status.ONGOING)


class NotificationListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        limit_raw = request.query_params.get("limit", "20")
        try:
            limit = max(1, min(int(limit_raw), 100))
        except (TypeError, ValueError):
            limit = 20

        queryset = Notification.objects.filter(user=request.user).order_by("-created_at")[:limit]
        unread_count = get_unread_count(request.user.id)
        return Response(
            {
                "results": NotificationSerializer(queryset, many=True).data,
                "unread_count": unread_count,
            }
        )


class NotificationMarkReadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        notification_id = request.data.get("notification_id")
        if notification_id:
            updated = Notification.objects.filter(
                user=request.user,
                id=notification_id,
                is_read=False,
            ).update(is_read=True)
            if updated:
                invalidate_unread_cache(request.user.id)
            return Response({"ok": updated > 0})

        updated = Notification.objects.filter(user=request.user, is_read=False).update(is_read=True)
        invalidate_unread_cache(request.user.id)
        return Response({"ok": True, "updated": updated})
