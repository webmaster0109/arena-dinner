from __future__ import annotations

import logging
from dataclasses import dataclass

from django.utils import timezone

from config.email_events import send_tournament_winner_email

from .models import PrizeDistribution, PrizeDistributionEntry, WinnerEmailDeliveryLog

logger = logging.getLogger(__name__)


@dataclass(slots=True)
class WinnerEmailDispatchStats:
    attempted: int = 0
    sent: int = 0
    failed: int = 0
    skipped: int = 0


def _position_summary(distribution: PrizeDistribution, entry: PrizeDistributionEntry) -> dict:
    summary = distribution.summary or {}
    positions = summary.get("positions") if isinstance(summary, dict) else []
    if not isinstance(positions, list):
        return {}
    for item in positions:
        if not isinstance(item, dict):
            continue
        if int(item.get("position") or 0) != int(entry.position or 0):
            continue
        if str(item.get("team_id") or "") == str(entry.team_id or ""):
            return item
    return {}


def _delivery_payload(distribution: PrizeDistribution, entry: PrizeDistributionEntry) -> dict:
    position_data = _position_summary(distribution, entry)
    return {
        "tournament_id": str(distribution.tournament_id),
        "distribution_id": str(distribution.id),
        "distribution_entry_id": str(entry.id),
        "position": int(entry.position or 0),
        "team_id": str(entry.team_id) if entry.team_id else None,
        "team_name": entry.team.name if entry.team_id and entry.team else None,
        "match_id": str(distribution.match_id),
        "match_number": int(distribution.match.match_number),
        "map_name": distribution.match.map or None,
        "result": {
            "total_points": position_data.get("total_points"),
            "kills": position_data.get("kills"),
            "placement_points": position_data.get("placement_points"),
            "kill_points": position_data.get("kill_points"),
        },
    }


def _send_for_log(
    *,
    log: WinnerEmailDeliveryLog,
    distribution: PrizeDistribution,
    entry: PrizeDistributionEntry,
    force_resend: bool,
) -> bool:
    if not force_resend and log.status == WinnerEmailDeliveryLog.Status.SENT:
        return False

    user = entry.user
    if user is None or not getattr(user, "email", "").strip():
        log.status = WinnerEmailDeliveryLog.Status.FAILED
        log.last_error = "Winner email skipped: missing user email."
        log.failed_at = timezone.now()
        log.last_attempt_at = timezone.now()
        log.attempt_count = int(log.attempt_count or 0) + 1
        log.save(
            update_fields=[
                "status",
                "last_error",
                "failed_at",
                "last_attempt_at",
                "attempt_count",
                "updated_at",
            ]
        )
        return False

    payload = dict(log.payload or {})
    result = payload.get("result") if isinstance(payload.get("result"), dict) else {}

    ok = send_tournament_winner_email(
        user=user,
        tournament=distribution.tournament,
        position=int(entry.position or 0),
        prize_amount=int(entry.amount or 0),
        team_name=payload.get("team_name"),
        match_number=payload.get("match_number"),
        map_name=payload.get("map_name"),
        total_points=result.get("total_points"),
        kills=result.get("kills"),
        placement_points=result.get("placement_points"),
        kill_points=result.get("kill_points"),
    )

    now = timezone.now()
    log.last_attempt_at = now
    log.attempt_count = int(log.attempt_count or 0) + 1
    if ok:
        log.status = WinnerEmailDeliveryLog.Status.SENT
        log.sent_at = now
        log.last_error = None
    else:
        log.status = WinnerEmailDeliveryLog.Status.FAILED
        log.failed_at = now
        log.last_error = "Email transport returned non-success status."
    log.save(
        update_fields=[
            "status",
            "last_attempt_at",
            "attempt_count",
            "sent_at",
            "failed_at",
            "last_error",
            "updated_at",
        ]
    )
    return ok


def dispatch_winner_emails_for_distribution(
    distribution: PrizeDistribution,
    *,
    force_resend: bool = False,
    only_failed: bool = False,
    target_log_ids: set[str] | None = None,
) -> WinnerEmailDispatchStats:
    stats = WinnerEmailDispatchStats()
    entries = list(
        distribution.entries.select_related("user", "team", "distribution", "distribution__match")
        .filter(position__in=[1, 2, 3])
        .order_by("position", "created_at")
    )

    for entry in entries:
        event_key = f"winner_email:{distribution.id}:{entry.id}"
        payload = _delivery_payload(distribution, entry)
        defaults = {
            "tournament": distribution.tournament,
            "distribution": distribution,
            "distribution_entry": entry,
            "user": entry.user,
            "email_to": (entry.user.email if entry.user else "") or "",
            "position": int(entry.position or 0),
            "prize_amount": int(entry.amount or 0),
            "payload": payload,
        }
        log, _created = WinnerEmailDeliveryLog.objects.get_or_create(
            event_key=event_key,
            defaults=defaults,
        )

        if target_log_ids and str(log.id) not in target_log_ids:
            stats.skipped += 1
            continue
        if only_failed and log.status != WinnerEmailDeliveryLog.Status.FAILED:
            stats.skipped += 1
            continue
        if not force_resend and log.status == WinnerEmailDeliveryLog.Status.SENT:
            stats.skipped += 1
            continue

        stats.attempted += 1
        sent = _send_for_log(
            log=log,
            distribution=distribution,
            entry=entry,
            force_resend=force_resend,
        )
        if sent:
            stats.sent += 1
        else:
            stats.failed += 1

    return stats


def dispatch_winner_emails_by_distribution_id(
    distribution_id: str,
    *,
    force_resend: bool = False,
    only_failed: bool = False,
    target_log_ids: set[str] | None = None,
) -> WinnerEmailDispatchStats:
    distribution = (
        PrizeDistribution.objects.select_related("tournament", "match")
        .prefetch_related("entries__user", "entries__team")
        .filter(id=distribution_id)
        .first()
    )
    if distribution is None:
        logger.warning("Winner email dispatch skipped. distribution=%s not found", distribution_id)
        return WinnerEmailDispatchStats()
    return dispatch_winner_emails_for_distribution(
        distribution,
        force_resend=force_resend,
        only_failed=only_failed,
        target_log_ids=target_log_ids,
    )
