from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/auth/", include("accounts.urls")),
    path("api/", include("tournaments.urls")),
    path("api/dashboards/", include("dashboards.urls")),
    path("api/referrals/", include("referrals.urls")),
    path("api/news/", include("news.urls")),
    path("api/uploads/", include("uploads.urls")),
    path("api/support/", include("support.urls")),
    path("api/payments/", include("payments.urls")),
    path("api/kyc/", include("kyc.urls")),
]
