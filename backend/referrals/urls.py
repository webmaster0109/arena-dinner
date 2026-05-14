from django.urls import path

from .views import (
    ReferralInviteHistoryView,
    ReferralOverviewView,
    ReferralProgressView,
    ReferralRewardHistoryView,
    SeasonPassClaimView,
    SeasonPassView,
)

urlpatterns = [
    path("overview/", ReferralOverviewView.as_view(), name="referrals-overview"),
    path("progress/", ReferralProgressView.as_view(), name="referrals-progress"),
    path("invites/", ReferralInviteHistoryView.as_view(), name="referrals-invites"),
    path("rewards/", ReferralRewardHistoryView.as_view(), name="referrals-rewards"),
    path("season-pass/", SeasonPassView.as_view(), name="season-pass"),
    path("season-pass/claim/", SeasonPassClaimView.as_view(), name="season-pass-claim"),
]
