from django.urls import path

from .views import ReferralOverviewView, SeasonPassClaimView, SeasonPassView

urlpatterns = [
    path("overview/", ReferralOverviewView.as_view(), name="referrals-overview"),
    path("season-pass/", SeasonPassView.as_view(), name="season-pass"),
    path("season-pass/claim/", SeasonPassClaimView.as_view(), name="season-pass-claim"),
]
