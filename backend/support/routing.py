from django.urls import path

from .consumers import SupportTicketConsumer

websocket_urlpatterns = [
    path("ws/support/tickets/", SupportTicketConsumer.as_asgi()),
]
