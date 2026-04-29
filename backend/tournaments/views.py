import logging
import heapq

from django.db import transaction as db_transaction
from django.db.models import F, Max, Q, Sum
from django.utils import timezone
from .notification_cache import get_unread_count, invalidate_unread_cache
from rest_framework import permissions, status, viewsets
from rest_framework.views import APIView
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from accounts.models import User
from accounts.wallets import WalletError, credit_wallet, debit_wallet
from config.observability import observe_event
from config.email_events import send_refund_initiated_email
from dashboards.read_models import get_tournament_leaderboard_rows
from dashboards.tasks import queue_tournament_leaderboard_snapshot_refresh
from .leaderboard import update_team_scores_bulk
from .tasks import push_leaderboard_delta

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
    ScoreEvent,
    Team,
    Tenant,
    Tournament,
    Transaction,
)
from .serializers import (
    KillFeedEventSerializer,
    LeaderboardEntrySerializer,
    MatchScheduleSerializer,
    NotificationSerializer,
    PrizeDistributionSerializer,
    ScoreEventSerializer,
    TeamSerializer,
    TournamentSerializer,
)
from .scheduling import detect_tournament_schedule_conflicts, get_upcoming_match_heap


logger = logging.getLogger(__name__)


class IsOrganizerOrAdmin(permissions.BasePermission):
    def has_permission(self, request, _view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role in {"organizer", "admin"}
        )


class TournamentViewSet(viewsets.ModelViewSet):
    queryset = Tournament.objects.select_related("organizer", "tenant")
    serializer_class = TournamentSerializer

    def get_permissions(self):
        if self.action in {"create", "update", "partial_update", "destroy", "my"}:
            permission_classes = [IsOrganizerOrAdmin]
        else:
            permission_classes = [permissions.AllowAny]
        return [permission() for permission in permission_classes]

    def get_queryset(self):
        queryset = self.queryset.all()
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

    def perform_create(self, serializer):
        tenant = self._resolve_tenant_for_write(self.request)
        serializer.save(organizer=self.request.user, tenant=tenant)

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
        return request_user.role == "organizer" and tournament.organizer_id == request_user.id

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
                    title="Prize Credited",
                    message=(
                        f"You finished #{position} in {tournament.title}. "
                        f"₹{share / 100:.2f} has been credited to your Winning Balance."
                    ),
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
                    "recipients": recipient_payload,
                }
            )

        distribution.total_distributed = total_distributed
        distribution.summary = {"positions": summary_positions}
        distribution.save(update_fields=["total_distributed", "summary"])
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
            serializer.save(start_date=timezone.now(), tenant=tenant)
            return

        if next_status == Tournament.Status.ONGOING and tournament.status == Tournament.Status.ONGOING:
            serializer.save(start_date=tournament.start_date, tenant=tenant)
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
                match_number = max(1, int(match_number_raw))
            except (TypeError, ValueError) as exc:
                raise ValidationError({"detail": "match_number must be a positive integer."}) from exc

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

            return Response(
                {
                    "match_number": match_number,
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
            match_number = max(1, int(match_number_raw))
        except (TypeError, ValueError) as exc:
            raise ValidationError({"detail": "match_number must be a positive integer."}) from exc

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
            match = Match.objects.select_for_update().filter(tournament=tournament, match_number=match_number).first()
            if match is None:
                match = Match.objects.create(
                    tournament=tournament,
                    match_number=match_number,
                    round=1,
                    status=Match.Status.IN_PROGRESS,
                )
            elif match.status == Match.Status.SCHEDULED:
                match.status = Match.Status.IN_PROGRESS
                match.started_at = match.started_at or timezone.now()
                match.save(update_fields=["status", "started_at"])

            locked_tournament = Tournament.objects.select_for_update().get(id=tournament.id)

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

            if locked_tournament.status in {Tournament.Status.OPEN, Tournament.Status.DRAFT}:
                locked_tournament.status = Tournament.Status.ONGOING
                locked_tournament.start_date = timezone.now()
                locked_tournament.save(update_fields=["status", "start_date", "updated_at"])

            tournament = locked_tournament

        mark_completed = request.data.get("mark_completed")
        prize_distribution = None
        if isinstance(mark_completed, bool) and mark_completed:
            if match.status != Match.Status.COMPLETED:
                match.status = Match.Status.COMPLETED
                if not match.ended_at:
                    match.ended_at = timezone.now()
                match.save(update_fields=["status", "ended_at"])
            if tournament.status != Tournament.Status.COMPLETED:
                tournament.status = Tournament.Status.COMPLETED
                tournament.save(update_fields=["status", "updated_at"])
            with db_transaction.atomic():
                locked_match = Match.objects.select_for_update().get(id=match.id)
                locked_tournament = Tournament.objects.select_for_update().get(id=tournament.id)
                prize_distribution = self._distribute_prizes_for_match(
                    tournament=locked_tournament,
                    match=locked_match,
                    triggered_by=request.user,
                )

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
        return Response(
            {
                "ok": True,
                "match_number": match_number,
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
