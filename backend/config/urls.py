from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path

from news.seo import robots_txt, sitemap_xml


def health(request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("robots.txt", robots_txt),
    path("sitemap.xml", sitemap_xml),
    path("api/seo/sitemap.xml", sitemap_xml),
    path("api/health/", health),
    path("admin/", admin.site.urls),
    path("api/auth/", include("accounts.urls")),
    path("api/", include("tournaments.urls")),
    path("api/dashboards/", include("dashboards.urls")),
    path("api/referrals/", include("referrals.urls")),
    path("api/achievements/", include("achievements.urls")),
    path("api/push-notifications/", include("push_notifications.urls")),
    path("api/news/", include("news.urls")),
    path("api/uploads/", include("uploads.urls")),
    path("api/support/", include("support.urls")),
    path("api/payments/", include("payments.urls")),
    path("api/kyc/", include("kyc.urls")),
]
