from __future__ import annotations

from dataclasses import dataclass

from django.db.models import Avg, Count, Min, Sum
from django.utils import timezone

from accounts.models import User
from kyc.models import KYCProfile, PhoneVerification
from referrals.models import Referral
from tournaments.models import (
    MatchResult,
    PrizeDistributionEntry,
    Registration,
    Team,
    TeamMember,
    Tournament,
    Transaction,
    WithdrawalRequest,
)

SUCCESSFUL_REFERRAL_STATUSES = {
    Referral.Status.CONFIRMED,
    Referral.Status.REWARDED,
}


@dataclass(frozen=True)
class VerificationSnapshot:
    email_verified: bool
    phone_verified: bool
    kyc_verified: bool
    kyc_status: str


def _clamp(value: int, low: int, high: int) -> int:
    return max(low, min(high, value))


def _int(value) -> int:
    return int(value or 0)


def _user_team_ids(user: User) -> list:
    member_team_ids = TeamMember.objects.filter(user=user).values_list("team_id", flat=True)
    captain_team_ids = Team.objects.filter(captain=user).values_list("id", flat=True)
    return list(set([*member_team_ids, *captain_team_ids]))


def _verification_snapshot(user: User) -> VerificationSnapshot:
    kyc = KYCProfile.objects.filter(user=user).only("status").first()
    phone_number = "".join(ch for ch in str(user.phone_number or "") if ch.isdigit())
    if len(phone_number) == 12 and phone_number.startswith("91"):
        phone_number = phone_number[2:]

    phone_qs = PhoneVerification.objects.filter(user=user, status=PhoneVerification.Status.VERIFIED)
    if phone_number:
        phone_qs = phone_qs.filter(phone_number=phone_number)

    return VerificationSnapshot(
        email_verified=bool(user.is_email_verified),
        phone_verified=phone_qs.exists(),
        kyc_verified=bool(kyc and kyc.status == KYCProfile.Status.VERIFIED),
        kyc_status=kyc.status if kyc else KYCProfile.Status.NOT_STARTED,
    )


def _referral_rank(successful_referrals: int) -> dict:
    active_referrers = (
        Referral.objects.filter(status__in=SUCCESSFUL_REFERRAL_STATUSES)
        .values("referrer_id")
        .distinct()
        .count()
    )
    if successful_referrals <= 0 or active_referrers <= 0:
        return {
            "rank": None,
            "total_ranked": active_referrers,
            "percentile": None,
        }

    better_referrers = (
        Referral.objects.filter(status__in=SUCCESSFUL_REFERRAL_STATUSES)
        .values("referrer_id")
        .annotate(successful_count=Count("id"))
        .filter(successful_count__gt=successful_referrals)
        .count()
    )
    rank = better_referrers + 1
    percentile = round(((active_referrers - rank + 1) / active_referrers) * 100)
    return {
        "rank": rank,
        "total_ranked": active_referrers,
        "percentile": _clamp(percentile, 1, 100),
    }


def _fair_play_payload(
    *,
    verification: VerificationSnapshot,
    completed_tournaments: int,
    rejected_registrations: int,
    failed_financial_transactions: int,
    rejected_withdrawals: int,
    account_age_days: int,
) -> dict:
    score = 62
    signals: list[str] = []
    penalties: list[str] = []

    if verification.email_verified:
        score += 5
        signals.append("Email verified")
    if verification.phone_verified:
        score += 6
        signals.append("Phone verified")
    if verification.kyc_verified:
        score += 12
        signals.append("KYC verified")
    if completed_tournaments:
        participation_bonus = min(10, completed_tournaments * 2)
        score += participation_bonus
        signals.append(f"{completed_tournaments} completed tournament{'s' if completed_tournaments != 1 else ''}")
    if account_age_days >= 30:
        score += min(5, account_age_days // 90 + 1)
        signals.append("Established account")

    registration_penalty = min(18, rejected_registrations * 6)
    if registration_penalty:
        score -= registration_penalty
        penalties.append(f"{rejected_registrations} rejected registration{'s' if rejected_registrations != 1 else ''}")

    financial_penalty = min(12, failed_financial_transactions * 3)
    if financial_penalty:
        score -= financial_penalty
        penalties.append(f"{failed_financial_transactions} failed payment event{'s' if failed_financial_transactions != 1 else ''}")

    withdrawal_penalty = min(12, rejected_withdrawals * 6)
    if withdrawal_penalty:
        score -= withdrawal_penalty
        penalties.append(f"{rejected_withdrawals} rejected withdrawal{'s' if rejected_withdrawals != 1 else ''}")

    score = _clamp(score, 0, 100)
    if score >= 90:
        label = "Excellent"
    elif score >= 75:
        label = "Strong"
    elif score >= 55:
        label = "Building"
    else:
        label = "Needs Review"

    return {
        "score": score,
        "label": label,
        "signals": signals,
        "penalties": penalties,
    }


def _badges_payload(
    *,
    user: User,
    verification: VerificationSnapshot,
    wins: int,
    top_three_finishes: int,
    completed_tournaments: int,
    total_kills: int,
    prize_total: int,
    successful_referrals: int,
    team_count: int,
) -> list[dict]:
    badges: list[dict] = []

    def add_badge(code: str, label: str, description: str, tier: str = "bronze") -> None:
        badges.append(
            {
                "code": code,
                "label": label,
                "description": description,
                "tier": tier,
            }
        )

    if verification.kyc_verified:
        add_badge("verified_kyc", "Verified Player", "KYC verification is complete.", "gold")
    elif verification.email_verified:
        add_badge("verified_email", "Email Verified", "Email ownership is verified.", "bronze")

    if verification.phone_verified:
        add_badge("phone_verified", "Phone Secured", "Phone number is verified for payment flows.", "silver")
    if wins > 0:
        add_badge("winner", "Tournament Winner", f"{wins} tournament win{'s' if wins != 1 else ''}.", "gold")
    if top_three_finishes >= 3:
        add_badge("podium_regular", "Podium Regular", f"{top_three_finishes} top-three finishes.", "silver")
    if completed_tournaments >= 10:
        add_badge("veteran", "Arena Veteran", "Completed 10 or more tournaments.", "gold")
    elif completed_tournaments >= 3:
        add_badge("regular", "Regular Competitor", "Completed 3 or more tournaments.", "silver")
    if total_kills >= 100:
        add_badge("sharpshooter", "Sharpshooter", "100 or more recorded kills.", "gold")
    elif total_kills >= 25:
        add_badge("fragger", "Fragger", "25 or more recorded kills.", "silver")
    if prize_total >= 100_000:
        add_badge("high_earner", "Prize Earner", "Earned at least Rs 1,000 in prizes.", "gold")
    if successful_referrals >= 5:
        add_badge("referral_builder", "Squad Builder", "5 or more successful referrals.", "silver")
    if user.role == User.Role.CAPTAIN or team_count > 0:
        add_badge("team_leader", "Team Leader", "Creates or leads teams.", "bronze")

    return badges


def build_player_reputation_payload(user: User) -> dict:
    team_ids = _user_team_ids(user)
    now = timezone.now()
    account_age_days = max(0, (now - user.created_at).days if user.created_at else 0)

    registrations_qs = Registration.objects.filter(team_id__in=team_ids)
    approved_registrations_qs = registrations_qs.exclude(
        approval_status=Registration.ApprovalStatus.REJECTED,
    )
    completed_tournament_ids = list(
        approved_registrations_qs.filter(tournament__status=Tournament.Status.COMPLETED)
        .values_list("tournament_id", flat=True)
        .distinct()
    )
    completed_tournaments = len(completed_tournament_ids)
    registered_tournaments = approved_registrations_qs.values("tournament_id").distinct().count()
    rejected_registrations = registrations_qs.filter(
        approval_status=Registration.ApprovalStatus.REJECTED,
    ).count()

    match_qs = MatchResult.objects.filter(team_id__in=team_ids)
    match_stats = match_qs.aggregate(
        matches_played=Count("match_id", distinct=True),
        total_kills=Sum("kills", default=0),
        total_points=Sum("total_points", default=0),
        average_placement=Avg("placement"),
        best_placement=Min("placement"),
    )
    wins = match_qs.filter(placement=1).values("match__tournament_id").distinct().count()
    top_three_finishes = match_qs.filter(placement__lte=3).values("match__tournament_id").distinct().count()
    win_rate = round((wins / completed_tournaments) * 100, 1) if completed_tournaments else 0.0

    prize_total = _int(
        Transaction.objects.filter(
            user=user,
            type=Transaction.Type.PRIZE_PAYOUT,
            status=Transaction.Status.SUCCESS,
        ).aggregate(total=Sum("amount", default=0))["total"]
    )
    failed_financial_transactions = Transaction.objects.filter(
        user=user,
        status=Transaction.Status.FAILED,
        type__in=[
            Transaction.Type.DEPOSIT,
            Transaction.Type.ENTRY_FEE,
            Transaction.Type.WITHDRAWAL,
        ],
    ).count()
    rejected_withdrawals = WithdrawalRequest.objects.filter(
        user=user,
        status=WithdrawalRequest.Status.REJECTED,
    ).count()

    successful_referrals = Referral.objects.filter(
        referrer=user,
        status__in=SUCCESSFUL_REFERRAL_STATUSES,
    ).count()
    total_referrals = Referral.objects.filter(referrer=user).count()
    referral_rank = _referral_rank(successful_referrals)
    verification = _verification_snapshot(user)
    team_count = len(team_ids)
    total_kills = _int(match_stats["total_kills"])

    badges = _badges_payload(
        user=user,
        verification=verification,
        wins=wins,
        top_three_finishes=top_three_finishes,
        completed_tournaments=completed_tournaments,
        total_kills=total_kills,
        prize_total=prize_total,
        successful_referrals=successful_referrals,
        team_count=team_count,
    )
    fair_play = _fair_play_payload(
        verification=verification,
        completed_tournaments=completed_tournaments,
        rejected_registrations=rejected_registrations,
        failed_financial_transactions=failed_financial_transactions,
        rejected_withdrawals=rejected_withdrawals,
        account_age_days=account_age_days,
    )

    recent_registrations = list(
        approved_registrations_qs.select_related("tournament", "team").order_by("-registered_at")[:8]
    )
    tournament_ids = [registration.tournament_id for registration in recent_registrations]
    result_rows = (
        MatchResult.objects.filter(team_id__in=team_ids, match__tournament_id__in=tournament_ids)
        .values("match__tournament_id", "team_id")
        .annotate(
            total_kills=Sum("kills", default=0),
            total_points=Sum("total_points", default=0),
            best_placement=Min("placement"),
        )
    )
    result_map = {
        (row["match__tournament_id"], row["team_id"]): row
        for row in result_rows
    }
    prize_rows = (
        PrizeDistributionEntry.objects.filter(user=user, distribution__tournament_id__in=tournament_ids)
        .values("distribution__tournament_id")
        .annotate(
            total_amount=Sum("amount", default=0),
            best_position=Min("position"),
        )
    )
    prize_map = {
        row["distribution__tournament_id"]: row
        for row in prize_rows
    }

    past_tournaments = []
    for registration in recent_registrations:
        tournament = registration.tournament
        team = registration.team
        result = result_map.get((registration.tournament_id, registration.team_id), {})
        prize = prize_map.get(registration.tournament_id, {})
        past_tournaments.append(
            {
                "registration_id": str(registration.id),
                "registered_at": registration.registered_at,
                "approval_status": registration.approval_status,
                "payment_status": registration.payment_status,
                "slot_number": registration.slot_number,
                "tournament": {
                    "id": str(tournament.id),
                    "title": tournament.title,
                    "game": tournament.game,
                    "status": tournament.status,
                    "start_date": tournament.start_date,
                    "prize_pool": tournament.prize_pool,
                },
                "team": {
                    "id": str(team.id),
                    "name": team.name,
                    "tag": team.tag,
                    "logo_url": team.logo_url,
                },
                "performance": {
                    "kills": _int(result.get("total_kills")),
                    "points": _int(result.get("total_points")),
                    "best_placement": result.get("best_placement"),
                    "prize_amount": _int(prize.get("total_amount")),
                    "prize_position": prize.get("best_position"),
                },
            }
        )

    return {
        "profile": {
            "id": str(user.id),
            "username": user.username,
            "display_name": user.display_name,
            "avatar_url": user.avatar_url,
            "role": user.role,
            "account_age_days": account_age_days,
        },
        "stats": {
            "registered_tournaments": registered_tournaments,
            "completed_tournaments": completed_tournaments,
            "matches_played": _int(match_stats["matches_played"]),
            "wins": wins,
            "top_three_finishes": top_three_finishes,
            "win_rate": win_rate,
            "total_kills": total_kills,
            "total_points": _int(match_stats["total_points"]),
            "average_placement": round(float(match_stats["average_placement"]), 2)
            if match_stats["average_placement"] is not None
            else None,
            "best_placement": match_stats["best_placement"],
            "prize_total": prize_total,
            "team_count": team_count,
        },
        "verification": {
            "email_verified": verification.email_verified,
            "phone_verified": verification.phone_verified,
            "kyc_verified": verification.kyc_verified,
            "kyc_status": verification.kyc_status,
        },
        "referrals": {
            "total_invites": total_referrals,
            "successful_invites": successful_referrals,
            **referral_rank,
        },
        "fair_play": fair_play,
        "badges": badges,
        "past_tournaments": past_tournaments,
    }
