from __future__ import annotations

from collections import defaultdict
from datetime import date as dt_date
from datetime import datetime, time, timedelta

from django.db.models import ExpressionWrapper, F, FloatField, Q, Sum, Count, Min, Max
from django.utils import timezone

from accounts.models import User
from tournaments.models import Registration, Team, TeamMember, Tenant, Tournament, Transaction
from tournaments.serializers import TournamentSerializer

from .models import (
    AdminFinanceSnapshot,
    DailyFinanceSummary,
    OrganizerDashboardSnapshot,
    PlayerDashboardSnapshot,
    TournamentLeaderboardSnapshot,
)


def _is_stale(updated_at, max_age_seconds: int) -> bool:
    if updated_at is None:
        return True
    age = timezone.now() - updated_at
    return age.total_seconds() > max_age_seconds


def _iso(value):
    if value is None:
        return None
    if timezone.is_aware(value):
        value = timezone.localtime(value)
    return value.isoformat()


def _team_ids_for_user(user: User) -> list:
    member_team_ids = TeamMember.objects.filter(user=user).values_list("team_id", flat=True)
    captain_team_ids = Team.objects.filter(captain=user).values_list("id", flat=True)
    return list(set(list(member_team_ids) + list(captain_team_ids)))


def refresh_player_dashboard_snapshot(user_id) -> PlayerDashboardSnapshot | None:
    user = User.objects.filter(id=user_id).first()
    if user is None:
        return None

    team_ids = _team_ids_for_user(user)

    active_registrations = Registration.objects.filter(
        team_id__in=team_ids,
        tournament__status__in=[Tournament.Status.OPEN, Tournament.Status.ONGOING],
    ).count()

    team_members_count = TeamMember.objects.filter(team_id__in=team_ids).count()

    total_earnings = (
        Transaction.objects.filter(user=user, type=Transaction.Type.PRIZE_PAYOUT)
        .aggregate(total=Sum("amount"))
        .get("total")
        or 0
    )

    active_tournaments_qs = (
        Tournament.objects.filter(
            status__in=[Tournament.Status.OPEN, Tournament.Status.ONGOING]
        )
        .select_related("organizer", "tenant")
        .order_by("-created_at")[:6]
    )
    active_tournaments = TournamentSerializer(active_tournaments_qs, many=True).data

    upcoming_obj = (
        Tournament.objects.filter(status=Tournament.Status.ONGOING)
        .select_related("organizer")
        .first()
    )
    if upcoming_obj is None:
        upcoming_obj = (
            Tournament.objects.filter(status=Tournament.Status.OPEN)
            .select_related("organizer")
            .first()
        )

    schedule_qs = Tournament.objects.exclude(start_date=None).order_by("start_date")[:3]

    first_team = Team.objects.filter(id__in=team_ids).first()
    roster: list[dict] = []
    if first_team is not None:
        roster = [
            {
                "id": str(member.user_id),
                "username": member.user.username,
                "is_captain": member.user_id == first_team.captain_id,
            }
            for member in TeamMember.objects.filter(team=first_team).select_related("user")
        ]

    payload = {
        "active_tournaments": active_tournaments,
        "upcoming_tournament": TournamentSerializer(upcoming_obj).data if upcoming_obj is not None else None,
        "schedule": TournamentSerializer(schedule_qs, many=True).data,
        "team_roster": roster,
    }

    snapshot, _ = PlayerDashboardSnapshot.objects.update_or_create(
        user=user,
        defaults={
            "active_registrations": int(active_registrations or 0),
            "team_members": int(team_members_count or 0),
            "wallet_balance": int(user.wallet_balance or 0),
            "deposit_balance": int(user.deposit_balance or 0),
            "winning_balance": int(user.winning_balance or 0),
            "total_earnings": int(total_earnings or 0),
            "payload": payload,
        },
    )
    return snapshot


def get_player_dashboard_snapshot_response(user_id, *, max_age_seconds: int = 120) -> dict:
    snapshot = PlayerDashboardSnapshot.objects.filter(user_id=user_id).first()
    if snapshot is None or _is_stale(snapshot.updated_at, max_age_seconds):
        snapshot = refresh_player_dashboard_snapshot(user_id)

    payload = dict((snapshot.payload or {}) if snapshot is not None else {})
    return {
        "stats": {
            "active_registrations": int(getattr(snapshot, "active_registrations", 0) or 0),
            "team_members": int(getattr(snapshot, "team_members", 0) or 0),
            "wallet_balance": int(getattr(snapshot, "wallet_balance", 0) or 0),
            "deposit_balance": int(getattr(snapshot, "deposit_balance", 0) or 0),
            "winning_balance": int(getattr(snapshot, "winning_balance", 0) or 0),
            "total_earnings": int(getattr(snapshot, "total_earnings", 0) or 0),
        },
        "active_tournaments": payload.get("active_tournaments") or [],
        "upcoming_tournament": payload.get("upcoming_tournament"),
        "schedule": payload.get("schedule") or [],
        "team_roster": payload.get("team_roster") or [],
    }


def refresh_organizer_dashboard_snapshot(organizer_id) -> OrganizerDashboardSnapshot | None:
    organizer = User.objects.filter(id=organizer_id).first()
    if organizer is None:
        return None

    owned_tenants_qs = Tenant.objects.filter(owner=organizer).order_by("name")
    active_tenant = owned_tenants_qs.first()

    tournaments_qs = Tournament.objects.filter(organizer=organizer)
    if active_tenant is not None:
        tournaments_qs = tournaments_qs.filter(tenant=active_tenant)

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

    entries_collected = int(agg["entries_collected"] or 0)
    prizes_distributed = int(agg["prizes_distributed"] or 0)
    active_count = int(agg["active_count"] or 0)

    recent_regs = Registration.objects.filter(tournament__organizer=organizer)
    if active_tenant is not None:
        recent_regs = recent_regs.filter(tournament__tenant=active_tenant)
    recent_regs = recent_regs.select_related("team", "tournament").order_by("-registered_at")[:5]

    payload = {
        "active_tenant_id": str(active_tenant.id) if active_tenant is not None else None,
        "tournaments": TournamentSerializer(tournaments_qs[:10], many=True).data,
        "recent_registrations": [
            {
                "team": reg.team.name,
                "tournament": reg.tournament.title,
                "time": _iso(reg.registered_at),
            }
            for reg in recent_regs
        ],
    }

    snapshot, _ = OrganizerDashboardSnapshot.objects.update_or_create(
        organizer=organizer,
        defaults={
            "total_entries_collected": entries_collected,
            "prizes_distributed": prizes_distributed,
            "net_revenue": int(entries_collected - prizes_distributed),
            "active_tournaments": active_count,
            "payload": payload,
        },
    )
    return snapshot


def get_organizer_dashboard_snapshot_response(organizer_id, *, max_age_seconds: int = 120) -> dict:
    snapshot = OrganizerDashboardSnapshot.objects.filter(organizer_id=organizer_id).first()
    if snapshot is None or _is_stale(snapshot.updated_at, max_age_seconds):
        snapshot = refresh_organizer_dashboard_snapshot(organizer_id)

    payload = dict((snapshot.payload or {}) if snapshot is not None else {})
    return {
        "stats": {
            "total_entries_collected": int(getattr(snapshot, "total_entries_collected", 0) or 0),
            "prizes_distributed": int(getattr(snapshot, "prizes_distributed", 0) or 0),
            "net_revenue": int(getattr(snapshot, "net_revenue", 0) or 0),
            "active_tournaments": int(getattr(snapshot, "active_tournaments", 0) or 0),
        },
        "tournaments": payload.get("tournaments") or [],
        "recent_registrations": payload.get("recent_registrations") or [],
        "active_tenant_id": payload.get("active_tenant_id"),
    }


def _serialize_admin_transaction(tx: Transaction) -> dict:
    return {
        "id": str(tx.id),
        "type": tx.type,
        "status": tx.status,
        "amount": int(tx.amount or 0),
        "description": tx.description,
        "external_reference": tx.external_reference,
        "created_at": _iso(tx.created_at),
        "metadata": tx.metadata or {},
        "user_id": str(tx.user_id),
        "user_username": tx.user.username,
        "user_email": tx.user.email,
        "tournament_id": str(tx.tournament_id) if tx.tournament_id else None,
        "tournament_title": tx.tournament.title if tx.tournament_id else None,
    }


def _to_local_date(value) -> dt_date:
    if isinstance(value, str):
        return dt_date.fromisoformat(value)
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            return timezone.localtime(value).date()
        return value.date()
    if isinstance(value, dt_date):
        return value
    if value is None:
        return timezone.localdate()
    if timezone.is_aware(value):
        return timezone.localtime(value).date()
    return value.date()


def refresh_daily_finance_summary(summary_date: dt_date) -> DailyFinanceSummary:
    summary_date = _to_local_date(summary_date)
    tz = timezone.get_current_timezone()
    start_at = timezone.make_aware(datetime.combine(summary_date, time.min), tz)
    end_at = start_at + timedelta(days=1)

    day_qs = Transaction.objects.filter(created_at__gte=start_at, created_at__lt=end_at)
    settled_qs = day_qs.filter(status=Transaction.Status.SUCCESS)

    deposits = int(
        settled_qs.filter(type=Transaction.Type.DEPOSIT).aggregate(total=Sum("amount")).get("total") or 0
    )
    entry_fees = int(
        settled_qs.filter(type=Transaction.Type.ENTRY_FEE).aggregate(total=Sum("amount")).get("total") or 0
    )
    prize_payouts = int(
        settled_qs.filter(type=Transaction.Type.PRIZE_PAYOUT).aggregate(total=Sum("amount")).get("total") or 0
    )
    withdrawals = int(
        settled_qs.filter(type=Transaction.Type.WITHDRAWAL).aggregate(total=Sum("amount")).get("total") or 0
    )
    refunds = int(
        settled_qs.filter(type=Transaction.Type.REFUND).aggregate(total=Sum("amount")).get("total") or 0
    )

    summary, _ = DailyFinanceSummary.objects.update_or_create(
        date=summary_date,
        defaults={
            "deposits": deposits,
            "entry_fees": entry_fees,
            "prize_payouts": prize_payouts,
            "withdrawals": withdrawals,
            "refunds": refunds,
            "platform_revenue": int(entry_fees + deposits),
            "total_count": int(day_qs.count()),
            "pending_count": int(day_qs.filter(status=Transaction.Status.PENDING).count()),
            "failed_count": int(day_qs.filter(status=Transaction.Status.FAILED).count()),
            "success_count": int(day_qs.filter(status=Transaction.Status.SUCCESS).count()),
        },
    )
    return summary


def refresh_daily_finance_summaries(date_from: dt_date, date_to: dt_date) -> int:
    start_date = _to_local_date(date_from)
    end_date = _to_local_date(date_to)
    if start_date > end_date:
        start_date, end_date = end_date, start_date

    refreshed = 0
    current = start_date
    while current <= end_date:
        refresh_daily_finance_summary(current)
        refreshed += 1
        current += timedelta(days=1)
    return refreshed


def _ensure_recent_daily_finance_summaries(days: int = 35) -> None:
    days = max(1, int(days))
    end_date = timezone.localdate()
    start_date = end_date - timedelta(days=days - 1)

    existing = set(
        DailyFinanceSummary.objects.filter(date__gte=start_date, date__lte=end_date).values_list("date", flat=True)
    )
    current = start_date
    while current <= end_date:
        if current not in existing:
            refresh_daily_finance_summary(current)
        current += timedelta(days=1)


def _bootstrap_daily_finance_summaries_if_empty() -> None:
    if DailyFinanceSummary.objects.exists():
        return

    bounds = Transaction.objects.aggregate(min_created=Min("created_at"), max_created=Max("created_at"))
    if not bounds["min_created"] or not bounds["max_created"]:
        return

    refresh_daily_finance_summaries(
        _to_local_date(bounds["min_created"]),
        _to_local_date(bounds["max_created"]),
    )


def refresh_admin_finance_snapshot() -> AdminFinanceSnapshot:
    transaction_qs = Transaction.objects.select_related("user", "tournament").order_by("-created_at")
    _bootstrap_daily_finance_summaries_if_empty()
    _ensure_recent_daily_finance_summaries(days=35)

    daily_totals = DailyFinanceSummary.objects.aggregate(
        platform_revenue=Sum("platform_revenue"),
        entry_fees=Sum("entry_fees"),
        deposits=Sum("deposits"),
        prize_payouts=Sum("prize_payouts"),
        withdrawals=Sum("withdrawals"),
        refunds=Sum("refunds"),
        total_count=Sum("total_count"),
        pending_count=Sum("pending_count"),
        failed_count=Sum("failed_count"),
        success_count=Sum("success_count"),
    )
    settled_qs = transaction_qs.filter(status=Transaction.Status.SUCCESS)

    summary = {
        "platform_revenue": int(daily_totals.get("platform_revenue") or 0),
        "entry_fees": int(daily_totals.get("entry_fees") or 0),
        "deposits": int(daily_totals.get("deposits") or 0),
        "prize_payouts": int(daily_totals.get("prize_payouts") or 0),
        "withdrawals": int(daily_totals.get("withdrawals") or 0),
        "refunds": int(daily_totals.get("refunds") or 0),
        "referral_bonuses": int(
            settled_qs.filter(type=Transaction.Type.REFERRAL_BONUS).aggregate(total=Sum("amount")).get("total")
            or 0
        ),
        "organizer_collections": int(
            settled_qs.filter(type=Transaction.Type.TOURNAMENT_COLLECTION)
            .aggregate(total=Sum("amount"))
            .get("total")
            or 0
        ),
        "wallet_debits": int(
            settled_qs.filter(type=Transaction.Type.WALLET_DEBIT)
            .aggregate(total=Sum("amount"))
            .get("total")
            or 0
        ),
        "total_count": int(daily_totals.get("total_count") or 0),
        "pending_count": int(daily_totals.get("pending_count") or 0),
        "failed_count": int(daily_totals.get("failed_count") or 0),
        "success_count": int(daily_totals.get("success_count") or 0),
    }
    payload = {
        "daily": [
            {
                "date": item.date.isoformat(),
                "deposits": int(item.deposits or 0),
                "entry_fees": int(item.entry_fees or 0),
                "prize_payouts": int(item.prize_payouts or 0),
                "withdrawals": int(item.withdrawals or 0),
                "refunds": int(item.refunds or 0),
                "platform_revenue": int(item.platform_revenue or 0),
            }
            for item in DailyFinanceSummary.objects.order_by("-date")[:30]
        ],
        "transactions": [
            _serialize_admin_transaction(tx)
            for tx in transaction_qs[:120]
        ],
    }

    snapshot, _ = AdminFinanceSnapshot.objects.update_or_create(
        scope="global",
        defaults={
            **summary,
            "payload": payload,
        },
    )
    return snapshot


def get_admin_finance_snapshot_response(*, max_age_seconds: int = 120) -> dict:
    snapshot = AdminFinanceSnapshot.objects.filter(scope="global").first()
    if snapshot is None or _is_stale(snapshot.updated_at, max_age_seconds):
        snapshot = refresh_admin_finance_snapshot()

    payload = dict(snapshot.payload or {})
    return {
        "summary": {
            "platform_revenue": int(snapshot.platform_revenue or 0),
            "entry_fees": int(snapshot.entry_fees or 0),
            "deposits": int(snapshot.deposits or 0),
            "prize_payouts": int(snapshot.prize_payouts or 0),
            "withdrawals": int(snapshot.withdrawals or 0),
            "refunds": int(snapshot.refunds or 0),
            "referral_bonuses": int(snapshot.referral_bonuses or 0),
            "organizer_collections": int(snapshot.organizer_collections or 0),
            "wallet_debits": int(snapshot.wallet_debits or 0),
            "total_count": int(snapshot.total_count or 0),
            "pending_count": int(snapshot.pending_count or 0),
            "failed_count": int(snapshot.failed_count or 0),
            "success_count": int(snapshot.success_count or 0),
        },
        "daily": payload.get("daily") or [],
        "transactions": payload.get("transactions") or [],
    }


def refresh_tournament_leaderboard_snapshot(tournament_id) -> TournamentLeaderboardSnapshot | None:
    tournament = Tournament.objects.filter(id=tournament_id).first()
    if tournament is None:
        TournamentLeaderboardSnapshot.objects.filter(tournament_id=tournament_id).delete()
        return None

    refresh_tournament_leaderboard_snapshots_bulk([tournament.id])
    return TournamentLeaderboardSnapshot.objects.filter(tournament_id=tournament.id).first()


def refresh_tournament_leaderboard_snapshots_bulk(tournament_ids=None) -> int:
    if tournament_ids is None:
        target_ids = list(Tournament.objects.values_list("id", flat=True))
    else:
        target_ids = [t_id for t_id in tournament_ids if t_id]

    if not target_ids:
        return 0

    rows = (
        Registration.objects.filter(
            tournament_id__in=target_ids,
            approval_status=Registration.ApprovalStatus.APPROVED,
            payment_status=Registration.PaymentStatus.PAID,
        )
        .values("tournament_id", "team_id", team_name=F("team__name"))
        .annotate(
            kills=Sum(
                "team__match_results__kills",
                filter=Q(team__match_results__match__tournament_id=F("tournament_id")),
            ),
            placement_points=Sum(
                "team__match_results__placement_points",
                filter=Q(team__match_results__match__tournament_id=F("tournament_id")),
            ),
            kill_points=Sum(
                "team__match_results__kill_points",
                filter=Q(team__match_results__match__tournament_id=F("tournament_id")),
            ),
            total_points=Sum(
                "team__match_results__total_points",
                filter=Q(team__match_results__match__tournament_id=F("tournament_id")),
            ),
        )
    )

    grouped: dict = defaultdict(list)
    for row in rows:
        grouped[row["tournament_id"]].append(
            {
                # JSONField payload must be JSON-serializable for PostgreSQL.
                "team_id": str(row["team_id"]),
                "team_name": row["team_name"],
                "kills": row["kills"] or 0,
                "placement": None,
                "placement_points": row["placement_points"] or 0,
                "kill_points": row["kill_points"] or 0,
                "total_points": row["total_points"] or 0,
                "change": "same",
            }
        )

    now = timezone.now()
    snapshot_objects: list[TournamentLeaderboardSnapshot] = []
    for tournament_id in target_ids:
        leaderboard = grouped.get(tournament_id, [])
        leaderboard.sort(key=lambda x: (x["total_points"], x["kills"]), reverse=True)
        for index, row in enumerate(leaderboard, start=1):
            row["rank"] = index

        snapshot_objects.append(
            TournamentLeaderboardSnapshot(
                tournament_id=tournament_id,
                total_rows=len(leaderboard),
                payload={"rows": leaderboard},
                updated_at=now,
            )
        )

    TournamentLeaderboardSnapshot.objects.bulk_create(
        snapshot_objects,
        update_conflicts=True,
        unique_fields=["tournament"],
        update_fields=["total_rows", "payload", "updated_at"],
    )
    return len(snapshot_objects)


def get_tournament_leaderboard_rows(tournament_id, *, max_age_seconds: int = 45) -> list[dict]:
    snapshot = TournamentLeaderboardSnapshot.objects.filter(tournament_id=tournament_id).first()
    if snapshot is None or _is_stale(snapshot.updated_at, max_age_seconds):
        snapshot = refresh_tournament_leaderboard_snapshot(tournament_id)
    if snapshot is None:
        return []
    return list((snapshot.payload or {}).get("rows") or [])
