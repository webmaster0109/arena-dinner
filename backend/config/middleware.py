"""
ServerPushMiddleware — HTTP/2 server push / preload hints.

Adds a `Link: rel=preload` header to every HTML response so browsers
can begin fetching the critical React JS and CSS bundles before they
finish parsing the HTML.  Works over HTTP/1.1 as a browser hint and
triggers actual HTTP/2 server push when the backend sits behind an
nginx proxy compiled with ngx_http_v2_module and http2_push_preload on.

The Vite manifest (dist/.vite/manifest.json) is read once and cached.
A static fallback is used when the manifest is absent (local dev).
"""
from __future__ import annotations

import json
import logging
import time
from functools import lru_cache
from pathlib import Path

from django.conf import settings
from django.db import connection

from .observability import new_request_id, record_request_metric

logger = logging.getLogger(__name__)

_STATIC_FALLBACK_LINKS = (
    "</assets/index.js>; rel=preload; as=script; crossorigin, "
    "</assets/app-lib.js>; rel=preload; as=script; crossorigin"
)


@lru_cache(maxsize=1)
def _build_link_header() -> str | None:
    """
    Parse dist/.vite/manifest.json and return the Link header value
    covering all entry-point JS files and their imported CSS.
    Cached forever — the manifest is static after each build.
    """
    try:
        base = Path(getattr(settings, "BASE_DIR", "."))
        manifest_path = base.parent / "frontend" / "dist" / ".vite" / "manifest.json"
        if not manifest_path.exists():
            manifest_path = base.parent / "frontend" / "dist" / "manifest.json"
        if not manifest_path.exists():
            return _STATIC_FALLBACK_LINKS

        manifest: dict = json.loads(manifest_path.read_text())
        links: list[str] = []

        for _key, entry in manifest.items():
            if not entry.get("isEntry"):
                continue
            js_file = entry.get("file", "")
            if js_file:
                links.append(f"</{js_file}>; rel=preload; as=script; crossorigin")
            for css_file in entry.get("css", []):
                links.append(f"</{css_file}>; rel=preload; as=style")

        return ", ".join(links) if links else _STATIC_FALLBACK_LINKS

    except Exception:
        logger.debug("ServerPushMiddleware: could not read Vite manifest", exc_info=True)
        return _STATIC_FALLBACK_LINKS


class ServerPushMiddleware:
    """
    Injects preload Link headers on HTML responses.

    Place before SecurityMiddleware in MIDDLEWARE so headers are always
    set regardless of downstream processing.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)

        content_type = response.get("Content-Type", "")
        if "text/html" not in content_type:
            return response

        links = _build_link_header()
        if links:
            existing = response.get("Link", "")
            response["Link"] = f"{existing}, {links}" if existing else links

        return response


class _DBQueryCounter:
    def __init__(self):
        self.count = 0

    def __call__(self, execute, sql, params, many, context):
        self.count += 1
        return execute(sql, params, many, context)


class RequestObservabilityMiddleware:
    """
    Structured per-request observability metrics.
    Captures: request_id, user_id, endpoint, status_code, db_query_count, response_time_ms
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request_id = request.headers.get("X-Request-ID") or new_request_id()
        request.request_id = request_id

        start = time.perf_counter()
        query_counter = _DBQueryCounter()
        response = None

        try:
            with connection.execute_wrapper(query_counter):
                response = self.get_response(request)
            return response
        finally:
            elapsed_ms = int((time.perf_counter() - start) * 1000)
            status_code = int(getattr(response, "status_code", 500))
            endpoint = str(request.path or "")
            user = getattr(request, "user", None)
            user_id = str(getattr(user, "id", "")) if getattr(user, "is_authenticated", False) else None

            payload = {
                "request_id": request_id,
                "user_id": user_id,
                "endpoint": endpoint,
                "status_code": status_code,
                "db_query_count": int(query_counter.count),
                "response_time_ms": elapsed_ms,
            }
            logger.info("request_observation %s", json.dumps(payload, default=str))
            record_request_metric(
                endpoint=endpoint,
                response_time_ms=elapsed_ms,
                status_code=status_code,
                db_query_count=int(query_counter.count),
            )
            if response is not None:
                response["X-Request-ID"] = request_id
