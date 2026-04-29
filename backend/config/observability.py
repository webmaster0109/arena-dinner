from __future__ import annotations

import json
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone as dt_timezone

import redis as redis_lib
from django.conf import settings
from django.db import connection

_pool: redis_lib.ConnectionPool | None = None

_COUNTERS_KEY = "obs:counters"
_GAUGES_KEY = "obs:gauges"
_SLOW_REQ_KEY = "obs:slow_requests"
_EVENTS_KEY = "obs:events"
_LEADERBOARD_TIMINGS_KEY = "obs:leaderboard_rebuild_ms"
_MAX_EVENTS = 500
_MAX_SLOW_REQUESTS = 200
_MAX_LEADERBOARD_TIMINGS = 200


def _redis() -> redis_lib.Redis:
    global _pool
    if _pool is None:
        _pool = redis_lib.ConnectionPool.from_url(
            settings.REDIS_URL,
            decode_responses=True,
            socket_timeout=1.5,
            socket_connect_timeout=1.5,
            health_check_interval=30,
            max_connections=100,
        )
    return redis_lib.Redis(connection_pool=_pool)


def new_request_id() -> str:
    return str(uuid.uuid4())


def now_iso() -> str:
    return datetime.now(dt_timezone.utc).isoformat()


def observe_event(event_type: str, **fields) -> None:
    payload = {
        "ts": now_iso(),
        "event_type": event_type,
        **fields,
    }
    try:
        r = _redis()
        pipe = r.pipeline(transaction=False)
        pipe.lpush(_EVENTS_KEY, json.dumps(payload, default=str))
        pipe.ltrim(_EVENTS_KEY, 0, _MAX_EVENTS - 1)
        pipe.execute()
    except Exception:
        return


def incr_counter(name: str, amount: int = 1) -> None:
    try:
        _redis().hincrby(_COUNTERS_KEY, name, int(amount))
    except Exception:
        return


def set_gauge(name: str, value: int | float) -> None:
    try:
        _redis().hset(_GAUGES_KEY, name, value)
    except Exception:
        return


def add_gauge(name: str, delta: int | float) -> None:
    try:
        _redis().hincrbyfloat(_GAUGES_KEY, name, float(delta))
    except Exception:
        return


def record_request_metric(*, endpoint: str, response_time_ms: int, status_code: int, db_query_count: int) -> None:
    try:
        r = _redis()
        pipe = r.pipeline(transaction=False)
        pipe.hincrby(_COUNTERS_KEY, "http_requests_total", 1)
        pipe.hincrby(_COUNTERS_KEY, f"http_status_{status_code}", 1)
        pipe.hincrby(_COUNTERS_KEY, "http_response_time_total_ms", int(response_time_ms))
        pipe.hincrby(_COUNTERS_KEY, "http_db_queries_total", int(db_query_count))
        pipe.hincrby(_COUNTERS_KEY, f"http_endpoint_hits:{endpoint}", 1)

        slow_threshold_ms = int(getattr(settings, "OBS_SLOW_REQUEST_MS", 800))
        if response_time_ms >= slow_threshold_ms:
            pipe.hincrby(_COUNTERS_KEY, "slow_requests_total", 1)
            slow_payload = {
                "ts": now_iso(),
                "endpoint": endpoint,
                "status_code": int(status_code),
                "response_time_ms": int(response_time_ms),
                "db_query_count": int(db_query_count),
            }
            pipe.lpush(_SLOW_REQ_KEY, json.dumps(slow_payload, default=str))
            pipe.ltrim(_SLOW_REQ_KEY, 0, _MAX_SLOW_REQUESTS - 1)
        pipe.execute()
    except Exception:
        return


def mark_webhook_seen(provider: str, dedupe_key: str, *, ttl_seconds: int = 86400) -> bool:
    """
    Returns True when duplicate webhook key was already seen.
    """
    if not dedupe_key:
        return False
    key = f"obs:webhook:seen:{provider}:{dedupe_key}"
    try:
        was_set = _redis().set(key, "1", nx=True, ex=max(60, int(ttl_seconds)))
        duplicate = was_set is None
        if duplicate:
            incr_counter("duplicate_webhooks_total", 1)
        return duplicate
    except Exception:
        return False


def record_wallet_mismatch(**fields) -> None:
    incr_counter("wallet_mismatch_total", 1)
    observe_event("wallet_mismatch", **fields)


def record_leaderboard_rebuild(duration_ms: int, *, tournament_id: str | None = None) -> None:
    try:
        r = _redis()
        pipe = r.pipeline(transaction=False)
        pipe.hincrby(_COUNTERS_KEY, "leaderboard_rebuild_total", 1)
        pipe.hincrby(_COUNTERS_KEY, "leaderboard_rebuild_ms_total", int(duration_ms))
        payload = {"ts": now_iso(), "tournament_id": tournament_id, "duration_ms": int(duration_ms)}
        pipe.lpush(_LEADERBOARD_TIMINGS_KEY, json.dumps(payload, default=str))
        pipe.ltrim(_LEADERBOARD_TIMINGS_KEY, 0, _MAX_LEADERBOARD_TIMINGS - 1)
        pipe.execute()
    except Exception:
        return


@contextmanager
def timer() -> int:
    start = time.perf_counter()
    box = {"duration_ms": 0}
    try:
        yield box
    finally:
        box["duration_ms"] = int((time.perf_counter() - start) * 1000)


def get_observability_snapshot() -> dict:
    snapshot = {
        "counters": {},
        "gauges": {},
        "slow_endpoints": [],
        "recent_events": [],
        "leaderboard_rebuild_times": [],
        "celery_queue_length": {},
        "redis_memory": {},
        "postgres_slow_queries": {"count": 0, "samples": []},
    }

    try:
        r = _redis()
        snapshot["counters"] = {
            key: int(float(value))
            for key, value in r.hgetall(_COUNTERS_KEY).items()
        }
        snapshot["gauges"] = {
            key: float(value)
            for key, value in r.hgetall(_GAUGES_KEY).items()
        }
        snapshot["slow_endpoints"] = [json.loads(item) for item in r.lrange(_SLOW_REQ_KEY, 0, 49)]
        snapshot["recent_events"] = [json.loads(item) for item in r.lrange(_EVENTS_KEY, 0, 49)]
        snapshot["leaderboard_rebuild_times"] = [
            json.loads(item) for item in r.lrange(_LEADERBOARD_TIMINGS_KEY, 0, 49)
        ]

        queue_names = ["celery", "arenadinner"]
        queue_lengths: dict[str, int] = {}
        for name in queue_names:
            queue_lengths[name] = int(r.llen(name))
        snapshot["celery_queue_length"] = queue_lengths

        info_memory = r.info("memory")
        snapshot["redis_memory"] = {
            "used_memory": int(info_memory.get("used_memory", 0) or 0),
            "used_memory_human": str(info_memory.get("used_memory_human", "")),
            "maxmemory_human": str(info_memory.get("maxmemory_human", "")),
            "mem_fragmentation_ratio": float(info_memory.get("mem_fragmentation_ratio", 0.0) or 0.0),
        }
    except Exception:
        pass

    try:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    COUNT(*) AS slow_count
                FROM pg_stat_activity
                WHERE state = 'active'
                  AND pid <> pg_backend_pid()
                  AND query_start IS NOT NULL
                  AND now() - query_start > interval '1 second'
                """
            )
            slow_count = int(cursor.fetchone()[0] or 0)
            cursor.execute(
                """
                SELECT LEFT(query, 240), EXTRACT(EPOCH FROM (now() - query_start))::int AS age_seconds
                FROM pg_stat_activity
                WHERE state = 'active'
                  AND pid <> pg_backend_pid()
                  AND query_start IS NOT NULL
                  AND now() - query_start > interval '1 second'
                ORDER BY query_start ASC
                LIMIT 5
                """
            )
            samples = [{"query": row[0], "age_seconds": int(row[1] or 0)} for row in cursor.fetchall()]
        snapshot["postgres_slow_queries"] = {"count": slow_count, "samples": samples}
    except Exception:
        # Some DB users may not have access to pg_stat_activity.
        pass

    return snapshot
