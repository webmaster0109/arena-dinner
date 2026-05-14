from __future__ import annotations

from datetime import datetime
from xml.sax.saxutils import escape

from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from django.views.decorators.http import require_GET

from tournaments.models import Tournament

from .models import NewsPost


STATIC_SEO_ROUTES: tuple[tuple[str, str, str], ...] = (
    ("/", "daily", "1.0"),
    ("/tournaments", "hourly", "0.9"),
    ("/calendar", "hourly", "0.9"),
    ("/leaderboard", "hourly", "0.8"),
    ("/news", "daily", "0.8"),
    ("/about", "monthly", "0.5"),
    ("/contact", "monthly", "0.4"),
    ("/fair-play", "monthly", "0.4"),
)


def _base_url() -> str:
    return str(getattr(settings, "APP_BASE_URL", "http://localhost:5173")).rstrip("/")


def _absolute_url(path: str) -> str:
    if path.startswith("http://") or path.startswith("https://"):
        return path
    return f"{_base_url()}/{path.lstrip('/')}"


def _xml_date(value: datetime | None) -> str:
    if value is None:
        return timezone.now().date().isoformat()
    return timezone.localtime(value).date().isoformat()


def _url_entry(
    *,
    loc: str,
    lastmod: datetime | None = None,
    changefreq: str = "weekly",
    priority: str = "0.5",
    image_url: str | None = None,
    image_title: str | None = None,
) -> str:
    parts = [
        "  <url>",
        f"    <loc>{escape(loc)}</loc>",
        f"    <lastmod>{_xml_date(lastmod)}</lastmod>",
        f"    <changefreq>{escape(changefreq)}</changefreq>",
        f"    <priority>{escape(priority)}</priority>",
    ]
    if image_url:
        parts.extend(
            [
                "    <image:image>",
                f"      <image:loc>{escape(image_url)}</image:loc>",
                f"      <image:title>{escape(image_title or '')}</image:title>",
                "    </image:image>",
            ]
        )
    parts.append("  </url>")
    return "\n".join(parts)


@require_GET
def sitemap_xml(_request):
    entries: list[str] = []

    for path, changefreq, priority in STATIC_SEO_ROUTES:
        entries.append(
            _url_entry(
                loc=_absolute_url(path),
                changefreq=changefreq,
                priority=priority,
            )
        )

    news_posts = (
        NewsPost.objects.filter(is_published=True)
        .only("slug", "title", "updated_at", "published_at", "cover_image_url", "share_image_url")
        .order_by("-published_at", "-created_at")[:2000]
    )
    for post in news_posts:
        entries.append(
            _url_entry(
                loc=_absolute_url(f"/news/{post.slug}"),
                lastmod=post.updated_at or post.published_at,
                changefreq="weekly",
                priority="0.7",
                image_url=post.share_image_url or post.cover_image_url,
                image_title=post.title,
            )
        )

    tournaments = (
        Tournament.objects.filter(
            is_private=False,
            status__in=[
                Tournament.Status.OPEN,
                Tournament.Status.ONGOING,
                Tournament.Status.COMPLETED,
            ],
        )
        .only("id", "title", "updated_at", "banner_url", "status")
        .order_by("-updated_at")[:2000]
    )
    for tournament in tournaments:
        entries.append(
            _url_entry(
                loc=_absolute_url(f"/tournaments/{tournament.id}"),
                lastmod=tournament.updated_at,
                changefreq="hourly" if tournament.status == Tournament.Status.ONGOING else "daily",
                priority="0.8",
                image_url=tournament.banner_url,
                image_title=tournament.title,
            )
        )

    xml = "\n".join(
        [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
            'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
            *entries,
            "</urlset>",
            "",
        ]
    )
    return HttpResponse(xml, content_type="application/xml; charset=utf-8")


@require_GET
def robots_txt(_request):
    body = "\n".join(
        [
            "User-agent: *",
            "Allow: /",
            "Disallow: /admin/",
            "Disallow: /api/auth/",
            "Disallow: /api/dashboards/",
            f"Sitemap: {_absolute_url('/sitemap.xml')}",
            "",
        ]
    )
    return HttpResponse(body, content_type="text/plain; charset=utf-8")
