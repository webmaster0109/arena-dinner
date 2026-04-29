"""
Redis ZSET-backed leaderboard service.

Key schema
----------
lb:{tid}       ZSET   member=team_id  score=total_pts*1000+kills
lb:meta:{tid}  HASH   field=team_id   value=msgpack({n,k,pp,kp,tp})
lb:snap:{tid}  STRING msgpack([...ordered rows])  TTL=2 h

All multi-key operations are pipelined for atomicity.
"""
from __future__ import annotations

import time

import msgpack
import redis as redis_lib
from django.conf import settings

_pool: redis_lib.ConnectionPool | None = None

LB_KEY = "lb:{}"
META_KEY = "lb:meta:{}"
SNAP_KEY = "lb:snap:{}"
SNAP_TTL = 7200  # 2 h


def _r() -> redis_lib.Redis:
    global _pool
    if _pool is None:
        _pool = redis_lib.ConnectionPool.from_url(
            settings.REDIS_URL,
            max_connections=20,
            decode_responses=False,
        )
    return redis_lib.Redis(connection_pool=_pool)


def update_team_score(
    tournament_id: str,
    team_id: str,
    team_name: str,
    kills: int,
    placement_pts: int,
    kill_pts: int,
    total_pts: int,
) -> None:
    """Write / update one team's ZSET score and metadata atomically."""
    r = _r()
    # Pack kills into the fractional portion so equal total_pts are broken by kills.
    score = total_pts * 1000 + min(kills, 999)
    meta = msgpack.packb(
        {"n": team_name, "k": kills, "pp": placement_pts, "kp": kill_pts, "tp": total_pts},
        use_bin_type=True,
    )
    pipe = r.pipeline(transaction=False)
    pipe.zadd(LB_KEY.format(tournament_id), {team_id: score})
    pipe.hset(META_KEY.format(tournament_id), team_id, meta)
    pipe.execute()


def update_team_scores_bulk(
    tournament_id: str,
    entries: list[dict],
) -> None:
    """
    Bulk write/update many teams' ZSET scores + metadata in a single Redis pipeline.
    Expected entry keys: team_id, team_name, kills, placement_pts, kill_pts, total_pts.
    """
    if not entries:
        return

    r = _r()
    lb_key = LB_KEY.format(tournament_id)
    meta_key = META_KEY.format(tournament_id)
    pipe = r.pipeline(transaction=False)

    for row in entries:
        team_id = str(row["team_id"])
        kills = int(row.get("kills") or 0)
        placement_pts = int(row.get("placement_pts") or 0)
        kill_pts = int(row.get("kill_pts") or 0)
        total_pts = int(row.get("total_pts") or 0)
        score = total_pts * 1000 + min(kills, 999)
        meta = msgpack.packb(
            {
                "n": str(row.get("team_name") or "Unknown"),
                "k": kills,
                "pp": placement_pts,
                "kp": kill_pts,
                "tp": total_pts,
            },
            use_bin_type=True,
        )
        pipe.zadd(lb_key, {team_id: score})
        pipe.hset(meta_key, team_id, meta)

    pipe.execute()


def get_full_leaderboard(tournament_id: str) -> list[dict]:
    """Return full ordered leaderboard from Redis (rank 1 = highest score)."""
    r = _r()
    lb_key = LB_KEY.format(tournament_id)
    meta_key = META_KEY.format(tournament_id)

    members = r.zrevrange(lb_key, 0, -1, withscores=True)
    if not members:
        return []

    pipe = r.pipeline(transaction=False)
    for team_id_b, _ in members:
        pipe.hget(meta_key, team_id_b)
    meta_values = pipe.execute()

    rows: list[dict] = []
    for rank, ((team_id_b, _score), meta_b) in enumerate(zip(members, meta_values), start=1):
        if not meta_b:
            continue
        team_id = team_id_b.decode() if isinstance(team_id_b, bytes) else team_id_b
        m = msgpack.unpackb(meta_b, raw=False)
        rows.append({
            "id": team_id,
            "n": m["n"],
            "r": rank,
            "k": m["k"],
            "pp": m["pp"],
            "kp": m["kp"],
            "tp": m["tp"],
        })
    return rows


def compute_delta(tournament_id: str) -> tuple[list[dict], list[str]]:
    """
    Compare current ZSET state to last snapshot.
    Returns (rows_with_change_field, changed_team_ids).
    On first call (no snapshot) every team is in changed.
    """
    r = _r()
    snap_key = SNAP_KEY.format(tournament_id)

    current = get_full_leaderboard(tournament_id)
    if not current:
        return [], []

    snap_b = r.get(snap_key)
    _save_snapshot(r, snap_key, current)

    if snap_b is None:
        rows = [{**row, "ch": 0} for row in current]
        return rows, [row["id"] for row in current]

    prev: list[dict] = msgpack.unpackb(snap_b, raw=False)
    prev_by_id = {row["id"]: row for row in prev}

    changed: list[str] = []
    rows: list[dict] = []
    for row in current:
        prev_row = prev_by_id.get(row["id"])
        if prev_row is None:
            ch = 1
            changed.append(row["id"])
        else:
            prev_rank = prev_row["r"]
            if row["tp"] != prev_row["tp"] or row["r"] != prev_rank:
                changed.append(row["id"])
            ch = 0 if row["r"] == prev_rank else (1 if row["r"] < prev_rank else -1)
        rows.append({**row, "ch": ch})

    return rows, changed


def _save_snapshot(r: redis_lib.Redis, key: str, rows: list[dict]) -> None:
    r.set(key, msgpack.packb(rows, use_bin_type=True), ex=SNAP_TTL)


def invalidate(tournament_id: str) -> None:
    """Remove all leaderboard keys for a tournament (reset / cancel)."""
    _r().delete(
        LB_KEY.format(tournament_id),
        META_KEY.format(tournament_id),
        SNAP_KEY.format(tournament_id),
    )
