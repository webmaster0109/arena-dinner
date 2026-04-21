from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import NotificationListView, NotificationMarkReadView, TournamentViewSet

router = DefaultRouter()
router.register(r"tournaments", TournamentViewSet, basename="tournament")

urlpatterns = router.urls
urlpatterns += [
    path("notifications/", NotificationListView.as_view(), name="notifications-list"),
    path("notifications/mark-read/", NotificationMarkReadView.as_view(), name="notifications-mark-read"),
]
