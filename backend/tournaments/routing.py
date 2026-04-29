from django.urls import re_path

from .consumers import LeaderboardConsumer

websocket_urlpatterns = [
    re_path(
        r"ws/lb/(?P<tournament_id>[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/$",
        LeaderboardConsumer.as_asgi(),
    ),
]
