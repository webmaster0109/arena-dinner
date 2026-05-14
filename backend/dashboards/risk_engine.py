from __future__ import annotations

from datetime import timedelta

from django.db.models import Count
from django.utils import timezone

from accounts.models import User
from tournaments.models import Transaction, WithdrawalRequest

from .models import PaymentRiskReview

WITHDRAWAL_MAX_AMOUNT_PAISE = 1_000_000
PRIZE_PAYOUT_HIGH_AMOUNT_PAISE = 300_000


def _risk_level_from_score(score: int) -> str:
    if score >= 70:
        return PaymentRiskReview.RiskLevel.CRITICAL
    if score >= 45:
        return PaymentRiskReview.RiskLevel.HIGH
    if score >= 25:
        return PaymentRiskReview.RiskLevel.MEDIUM
    return PaymentRiskReview.RiskLevel.LOW


def _status_from_level(level: str) -> str:
    if level == PaymentRiskReview.RiskLevel.LOW:
        return PaymentRiskReview.Status.AUTO_CLEARED
    return PaymentRiskReview.Status.PENDING_REVIEW


def evaluate_withdrawal_risk(
    *,
    user: User,
    amount: int,
    payout_details: dict,
    transaction: Transaction | None = None,
    withdrawal: WithdrawalRequest | None = None,
) -> PaymentRiskReview:
    now = timezone.now()
    score = 0
    signals: dict[str, object] = {}

    if amount >= int(WITHDRAWAL_MAX_AMOUNT_PAISE * 0.8):
        score += 20
        signals["near_daily_limit"] = True

    attempts_24h = WithdrawalRequest.objects.filter(
        user=user,
        requested_at__gte=now - timedelta(hours=24),
    ).count()
    signals["withdraw_attempts_24h"] = attempts_24h
    if attempts_24h >= 2:
        score += 25

    failed_payments_72h = Transaction.objects.filter(
        user=user,
        status=Transaction.Status.FAILED,
        created_at__gte=now - timedelta(hours=72),
    ).count()
    signals["failed_payments_72h"] = failed_payments_72h
    if failed_payments_72h >= 3:
        score += 20

    account_age_days = (now - user.created_at).days if user.created_at else 9999
    signals["account_age_days"] = account_age_days
    if account_age_days < 7:
        score += 15

    topups_24h = Transaction.objects.filter(
        user=user,
        type=Transaction.Type.DEPOSIT,
        status=Transaction.Status.SUCCESS,
        created_at__gte=now - timedelta(hours=24),
    ).count()
    signals["topups_24h"] = topups_24h
    if topups_24h >= 4:
        score += 15

    current_method = str((payout_details or {}).get("method") or "").lower()
    if current_method:
        previous_methods = (
            WithdrawalRequest.objects.filter(user=user)
            .exclude(id=getattr(withdrawal, "id", None))
            .exclude(metadata__payout_details__method__isnull=True)
            .values_list("metadata__payout_details__method", flat=True)[:5]
        )
        previous_set = {str(value or "").lower() for value in previous_methods if str(value or "").strip()}
        signals["previous_payout_methods"] = sorted(previous_set)
        if previous_set and current_method not in previous_set:
            score += 10
            signals["payout_method_changed"] = True

    risk_level = _risk_level_from_score(score)
    review_status = _status_from_level(risk_level)

    defaults = {
        "risk_type": PaymentRiskReview.RiskType.WITHDRAWAL,
        "user": user,
        "transaction": transaction,
        "score": score,
        "risk_level": risk_level,
        "status": review_status,
        "signals": signals,
    }
    if withdrawal is not None:
        review, _ = PaymentRiskReview.objects.update_or_create(
            withdrawal=withdrawal,
            defaults=defaults,
        )
        return review
    return PaymentRiskReview.objects.create(withdrawal=None, **defaults)


def evaluate_prize_payout_risk(
    *,
    organizer: User,
    winner: User,
    amount: int,
    transaction: Transaction,
) -> PaymentRiskReview:
    now = timezone.now()
    score = 0
    signals: dict[str, object] = {}

    if amount >= PRIZE_PAYOUT_HIGH_AMOUNT_PAISE:
        score += 25
        signals["high_payout_amount"] = True

    failed_payouts_30d = Transaction.objects.filter(
        tournament__organizer=organizer,
        type=Transaction.Type.PRIZE_PAYOUT,
        status=Transaction.Status.FAILED,
        created_at__gte=now - timedelta(days=30),
    ).count()
    signals["organizer_failed_payouts_30d"] = failed_payouts_30d
    if failed_payouts_30d >= 3:
        score += 20

    winner_age_days = (now - winner.created_at).days if winner.created_at else 9999
    signals["winner_account_age_days"] = winner_age_days
    if winner_age_days < 3:
        score += 20

    if organizer.id == winner.id:
        score += 50
        signals["payout_to_organizer_account"] = True

    duplicate_payouts_today = (
        Transaction.objects.filter(
            tournament=transaction.tournament,
            user=winner,
            type=Transaction.Type.PRIZE_PAYOUT,
            created_at__date=now.date(),
        )
        .exclude(id=transaction.id)
        .aggregate(total=Count("id"))
        .get("total")
        or 0
    )
    signals["duplicate_payouts_today"] = int(duplicate_payouts_today)
    if duplicate_payouts_today > 0:
        score += 20

    risk_level = _risk_level_from_score(score)
    review_status = _status_from_level(risk_level)
    review, _ = PaymentRiskReview.objects.update_or_create(
        transaction=transaction,
        defaults={
            "risk_type": PaymentRiskReview.RiskType.PRIZE_PAYOUT,
            "user": winner,
            "score": score,
            "risk_level": risk_level,
            "status": review_status,
            "signals": signals,
        },
    )
    return review

