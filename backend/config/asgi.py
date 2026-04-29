import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

django_asgi_app = get_asgi_application()

try:
    from channels.auth import AuthMiddlewareStack
    from channels.routing import ProtocolTypeRouter, URLRouter

    from support.routing import websocket_urlpatterns as support_ws
    from tournaments.routing import websocket_urlpatterns as tournament_ws
except Exception:  # noqa: BLE001
    application = django_asgi_app
else:
    application = ProtocolTypeRouter(
        {
            "http": django_asgi_app,
            "websocket": AuthMiddlewareStack(
                URLRouter(tournament_ws + support_ws)
            ),
        }
    )
