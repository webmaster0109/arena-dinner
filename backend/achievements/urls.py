from django.urls import path

from .views import AchievementClaimView, AchievementOverviewView, DailyCheckInView

urlpatterns = [
    path("overview/", AchievementOverviewView.as_view(), name="achievements-overview"),
    path("check-in/", DailyCheckInView.as_view(), name="achievements-check-in"),
    path("claim/", AchievementClaimView.as_view(), name="achievements-claim"),
]
