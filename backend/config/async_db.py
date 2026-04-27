from __future__ import annotations

import asyncio
from typing import Any

from django.conf import settings

try:
    import asyncpg
except ImportError:  # pragma: no cover - dependency is installed in production requirements.
    asyncpg = None  # type: ignore[assignment]


_pool: Any | None = None


def _postgres_config() -> dict[str, Any]:
    database = settings.DATABASES["default"]
    engine = str(database.get("ENGINE") or "")
    if "postgresql" not in engine:
        raise RuntimeError("asyncpg is only available when the default database is PostgreSQL.")

    sslmode = str((database.get("OPTIONS") or {}).get("sslmode") or "").lower()
    host = database.get("HOST") or "127.0.0.1"
    return {
        "database": database.get("NAME"),
        "user": database.get("USER"),
        "password": database.get("PASSWORD"),
        "host": host,
        "port": int(database.get("PORT") or 5432),
        "ssl": sslmode in {"require", "verify-ca", "verify-full"},
        "min_size": int(getattr(settings, "ASYNC_DB_POOL_MIN_SIZE", 1)),
        "max_size": int(getattr(settings, "ASYNC_DB_POOL_MAX_SIZE", 10)),
        "command_timeout": float(getattr(settings, "ASYNC_DB_COMMAND_TIMEOUT", 5)),
    }


def async_db_enabled() -> bool:
    raw = getattr(settings, "ASYNC_DB_ENABLED", None)
    if raw is not None:
        return str(raw).strip().lower() in {"1", "true", "yes", "on"}

    host = str(settings.DATABASES["default"].get("HOST") or "127.0.0.1").strip().lower()
    return host in {"", "localhost", "127.0.0.1", "::1"}


async def get_pool():
    global _pool
    if not async_db_enabled():
        raise RuntimeError("asyncpg is disabled. Set ASYNC_DB_ENABLED=1 to enable the async Postgres read path.")
    if asyncpg is None:
        raise RuntimeError("asyncpg is not installed.")
    if _pool is None:
        connect_timeout = float(getattr(settings, "ASYNC_DB_CONNECT_TIMEOUT", 2))
        _pool = await asyncio.wait_for(asyncpg.create_pool(**_postgres_config()), timeout=connect_timeout)
    return _pool


async def fetchrow(query: str, *args: Any):
    pool = await get_pool()
    async with pool.acquire() as connection:
        return await connection.fetchrow(query, *args)


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
