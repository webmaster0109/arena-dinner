from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    NotificationListView,
    NotificationMarkReadView,
    TournamentTemplateViewSet,
    TournamentViewSet,
)

router = DefaultRouter()
router.register(r"tournaments", TournamentViewSet, basename="tournament")
router.register(r"tournament-templates", TournamentTemplateViewSet, basename="tournament-template")

urlpatterns = router.urls
urlpatterns += [
    path("notifications/", NotificationListView.as_view(), name="notifications-list"),
    path("notifications/mark-read/", NotificationMarkReadView.as_view(), name="notifications-mark-read"),
]
