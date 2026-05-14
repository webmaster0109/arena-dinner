from __future__ import annotations

from django.conf import settings
from rest_framework.response import Response


def _cookie_options(path: str) -> dict:
    options = {
        "path": path,
        "domain": settings.JWT_COOKIE_DOMAIN or None,
        "secure": settings.JWT_COOKIE_SECURE,
        "httponly": True,
        "samesite": settings.JWT_COOKIE_SAMESITE,
    }
    return {key: value for key, value in options.items() if value is not None}


def _max_age(setting_name: str) -> int:
    return int(settings.SIMPLE_JWT[setting_name].total_seconds())


def set_auth_cookies(response: Response, *, access: str, refresh: str | None = None) -> Response:
    response.set_cookie(
        settings.JWT_ACCESS_COOKIE_NAME,
        access,
        max_age=_max_age("ACCESS_TOKEN_LIFETIME"),
        **_cookie_options(settings.JWT_ACCESS_COOKIE_PATH),
    )
    if refresh is not None:
        response.set_cookie(
            settings.JWT_REFRESH_COOKIE_NAME,
            refresh,
            max_age=_max_age("REFRESH_TOKEN_LIFETIME"),
            **_cookie_options(settings.JWT_REFRESH_COOKIE_PATH),
        )
    return response


def clear_auth_cookies(response: Response) -> Response:
    response.delete_cookie(
        settings.JWT_ACCESS_COOKIE_NAME,
        path=settings.JWT_ACCESS_COOKIE_PATH,
        domain=settings.JWT_COOKIE_DOMAIN or None,
        samesite=settings.JWT_COOKIE_SAMESITE,
    )
    response.delete_cookie(
        settings.JWT_REFRESH_COOKIE_NAME,
        path=settings.JWT_REFRESH_COOKIE_PATH,
        domain=settings.JWT_COOKIE_DOMAIN or None,
        samesite=settings.JWT_COOKIE_SAMESITE,
    )
    return response
