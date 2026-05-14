from __future__ import annotations

from dataclasses import dataclass

from django.db import transaction

from .models import Match, MatchSchedule, MatchResult, PrizeDistribution, ScoreEvent, Tournament


class MatchPlanError(ValueError):
    """Raised when the tournament match plan cannot be enforced safely."""


# DSA: dictionary/hash map as source of truth for game -> map rotation.
GAME_TO_MAP_ROTATION: dict[str, tuple[str, ...]] = {
    Tournament.GameType.BGMI: ("Erangel", "Miramar", "Rondo"),
    Tournament.GameType.FREEFIRE: (
        "Bermuda",
        "Purgatory",
        "Kalahari",
        "Alpine",
        "Nexterra",
        "Solara",
    ),
    Tournament.GameType.COD_MOBILE: (
        "Isolated",
        "Blackout",
        "Alcatraz",
    ),
}

# DSA: set lookup for O(1) map validation per game.
GAME_TO_MAP_SET: dict[str, set[str]] = {
    game: set(maps) for game, maps in GAME_TO_MAP_ROTATION.items()
}

# DSA: dictionary/hash map for required matches per game.
GAME_TO_REQUIRED_MATCH_COUNT: dict[str, int] = {
    game: len(maps) for game, maps in GAME_TO_MAP_ROTATION.items()
}


def get_required_match_count_for_game(game: str) -> int:
    count = GAME_TO_REQUIRED_MATCH_COUNT.get(game)
    if count is None:
        raise MatchPlanError("Unsupported game type for tournament match plan.")
    return count


def get_map_rotation_for_game(game: str) -> list[str]:
    maps = GAME_TO_MAP_ROTATION.get(game)
    if maps is None:
        raise MatchPlanError("Unsupported game type for tournament map plan.")
    # DSA: array/list sequence returned for deterministic UI order.
    return list(maps)


def get_round_robin_map_for_match_number(*, game: str, match_number: int) -> str:
    if match_number < 1:
        raise MatchPlanError("Match number must be >= 1.")
    maps = GAME_TO_MAP_ROTATION.get(game)
    if not maps:
        raise MatchPlanError("Unsupported game type for tournament map plan.")
    # DSA: modulo for round-robin map assignment.
    return maps[(match_number - 1) % len(maps)]


def is_valid_map_for_game(*, game: str, map_name: str | None) -> bool:
    if not map_name:
        return False
    return map_name in GAME_TO_MAP_SET.get(game, set())


@transaction.atomic
def sync_tournament_match_plan(tournament: Tournament) -> list[Match]:
    """
    Ensure tournament has the exact required match count and map rotation
    for its game type.
    """
    required_count = get_required_match_count_for_game(tournament.game)
    existing_matches = list(
        Match.objects.select_for_update()
        .filter(tournament=tournament)
        .order_by("match_number")
    )
    existing_by_number = {match.match_number: match for match in existing_matches}

    # Remove extra matches only if they are clean (no dependent scoring data).
    extra_matches = [m for m in existing_matches if m.match_number > required_count]
    if extra_matches:
        extra_ids = [m.id for m in extra_matches]
        if MatchResult.objects.filter(match_id__in=extra_ids).exists():
            raise MatchPlanError("Cannot reduce match plan: extra matches already contain results.")
        if ScoreEvent.objects.filter(match_id__in=extra_ids).exists():
            raise MatchPlanError("Cannot reduce match plan: extra matches already contain score events.")
        if PrizeDistribution.objects.filter(match_id__in=extra_ids).exists():
            raise MatchPlanError("Cannot reduce match plan: extra matches already contain prize distributions.")
        MatchSchedule.objects.filter(match_id__in=extra_ids).delete()
        Match.objects.filter(id__in=extra_ids).delete()

    matches_to_create: list[Match] = []
    matches_to_update: list[Match] = []

    for match_number in range(1, required_count + 1):
        expected_map = get_round_robin_map_for_match_number(
            game=tournament.game,
            match_number=match_number,
        )
        existing = existing_by_number.get(match_number)
        if existing is None:
            matches_to_create.append(
                Match(
                    tournament=tournament,
                    match_number=match_number,
                    round=match_number,
                    map=expected_map,
                    status=Match.Status.SCHEDULED,
                )
            )
            continue

        update_fields = False
        if existing.round != match_number:
            existing.round = match_number
            update_fields = True
        if existing.map != expected_map:
            existing.map = expected_map
            update_fields = True
        if update_fields:
            matches_to_update.append(existing)

    if matches_to_create:
        Match.objects.bulk_create(matches_to_create)
    if matches_to_update:
        Match.objects.bulk_update(matches_to_update, ["round", "map"])

    return list(Match.objects.filter(tournament=tournament).order_by("match_number"))


@dataclass(slots=True)
class MatchPlanRow:
    match_id: str
    match_number: int
    round: int
    map: str
    status: str
    scheduled_at: str | None
    started_at: str | None
    ended_at: str | None


def build_tournament_match_plan_rows(tournament: Tournament) -> list[dict]:
    matches = list(
        Match.objects.filter(tournament=tournament).order_by("match_number")
    )
    schedule_by_match_id = {
        schedule.match_id: schedule
        for schedule in MatchSchedule.objects.filter(match__in=matches).select_related("match")
    }

    rows: list[dict] = []
    for match in matches:
        schedule = schedule_by_match_id.get(match.id)
        rows.append(
            {
                "match_id": str(match.id),
                "match_number": int(match.match_number),
                "round": int(match.round),
                "map": match.map or get_round_robin_map_for_match_number(
                    game=tournament.game,
                    match_number=int(match.match_number),
                ),
                "status": match.status,
                "scheduled_at": schedule.scheduled_at.isoformat() if schedule else match.scheduled_at.isoformat() if match.scheduled_at else None,
                "started_at": match.started_at.isoformat() if match.started_at else None,
                "ended_at": match.ended_at.isoformat() if match.ended_at else None,
            }
        )
    return rows
