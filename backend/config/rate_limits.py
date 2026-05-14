from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Any

import redis as redis_lib
from django.conf import settings
from rest_framework import status
from rest_framework.response import Response

logger = logging.getLogger(__name__)

_pool: redis_lib.ConnectionPool | None = None

_TOKEN_BUCKET_LUA = """
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])

local data = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(data[1])
local ts = tonumber(data[2])

if tokens == nil then
  tokens = capacity
end
if ts == nil then
  ts = now
end

local elapsed = now - ts
if elapsed < 0 then
  elapsed = 0
end

tokens = math.min(capacity, tokens + (elapsed * refill_rate))

local allowed = 0
local retry_after = 0
if tokens >= requested then
  allowed = 1
  tokens = tokens - requested
else
  retry_after = math.ceil((requested - tokens) / refill_rate)
end

redis.call('HMSET', key, 'tokens', tokens, 'ts', now)
local ttl = math.ceil((capacity / refill_rate) * 2)
if ttl < 60 then
  ttl = 60
end
redis.call('EXPIRE', key, ttl)

return {allowed, math.floor(tokens), retry_after}
"""


@dataclass(frozen=True, slots=True)
class RateLimitRule:
    scope: str
    capacity: int
    refill_seconds: int
    error_detail: str


RATE_LIMIT_RULES: dict[str, RateLimitRule] = {
    "login": RateLimitRule(
        scope="rate:login:email",
        capacity=5,
        refill_seconds=60,
        error_detail="Too many login attempts. Please try again shortly.",
    ),
    "register": RateLimitRule(
        scope="rate:register:ip",
        capacity=5,
        refill_seconds=600,
        error_detail="Too many registration attempts from this network. Please try again later.",
    ),
    "otp_send": RateLimitRule(
        scope="rate:otp_send:phone",
        capacity=3,
        refill_seconds=3600,
        error_detail="Too many OTP requests. Please wait before requesting another OTP.",
    ),
    "otp_verify": RateLimitRule(
        scope="rate:otp_verify:session",
        capacity=5,
        refill_seconds=600,
        error_detail="Too many OTP verification attempts. Please request a fresh OTP.",
    ),
    "payment_create": RateLimitRule(
        scope="rate:payment:user",
        capacity=10,
        refill_seconds=60,
        error_detail="Too many payment initiation requests. Please try again in a minute.",
    ),
    "withdrawal_request": RateLimitRule(
        scope="rate:withdraw:user",
        capacity=3,
        refill_seconds=86400,
        error_detail="Daily withdrawal request limit reached. Please try again tomorrow.",
    ),
    "kyc_submit": RateLimitRule(
        scope="rate:kyc:user",
        capacity=5,
        refill_seconds=3600,
        error_detail="Too many KYC submission attempts. Please try again later.",
    ),
    "support_ticket_create": RateLimitRule(
        scope="rate:support_ticket:user",
        capacity=5,
        refill_seconds=86400,
        error_detail="Daily support ticket limit reached. Please try again tomorrow.",
    ),
    "contact_us_submit": RateLimitRule(
        scope="rate:contact:ip",
        capacity=6,
        refill_seconds=3600,
        error_detail="Too many contact requests from this network. Please try again later.",
    ),
}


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


def _sanitize_identifier(value: Any) -> str:
    text = str(value or "").strip().lower()
    return text.replace(" ", "_") if text else "unknown"


def hit_rate_limit(
    rule_name: str,
    identifier: Any,
    *,
    tokens: int = 1,
) -> tuple[bool, int]:
    rule = RATE_LIMIT_RULES[rule_name]
    bucket_key = f"{rule.scope}:{_sanitize_identifier(identifier)}"
    refill_rate = float(rule.capacity) / float(rule.refill_seconds)
    now = float(time.time())

    try:
        raw = _redis().eval(
            _TOKEN_BUCKET_LUA,
            1,
            bucket_key,
            rule.capacity,
            refill_rate,
            now,
            int(tokens),
        )
        allowed = bool(int(raw[0]))
        retry_after = int(raw[2] or 0)
        return allowed, max(0, retry_after)
    except Exception as exc:  # noqa: BLE001
        if getattr(settings, "RATE_LIMIT_FAIL_CLOSED", True):
            retry_after = max(
                1,
                int(getattr(settings, "RATE_LIMIT_BACKEND_FAILURE_RETRY_AFTER_SECONDS", 60) or 60),
            )
            logger.error("rate-limit backend unavailable; blocking request (%s): %s", rule_name, exc)
            return False, -retry_after
        logger.warning("rate-limit backend unavailable; allowing request (%s): %s", rule_name, exc)
        return True, 0


def reject_response_for_rule(rule_name: str, retry_after: int) -> Response:
    if int(retry_after or 0) < 0:
        retry_after = abs(int(retry_after))
        payload = {
            "detail": "Traffic controls are temporarily unavailable. Please try again shortly.",
            "code": "rate_limit_backend_unavailable",
            "retry_after_seconds": retry_after,
        }
        return Response(
            payload,
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
            headers={"Retry-After": str(max(1, retry_after))},
        )

    rule = RATE_LIMIT_RULES[rule_name]
    payload = {
        "detail": rule.error_detail,
        "code": "rate_limit_exceeded",
        "retry_after_seconds": max(0, int(retry_after or 0)),
    }
    headers = {"Retry-After": str(max(1, int(retry_after or 1)))}
    return Response(payload, status=status.HTTP_429_TOO_MANY_REQUESTS, headers=headers)
