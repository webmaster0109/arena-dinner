from __future__ import annotations

from http.cookies import SimpleCookie

from django.conf import settings
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import AccessToken

from accounts.models import User
from config.observability import add_gauge, observe_event


class SupportTicketConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        token = self._extract_token()
        if not token:
            await self.close(code=4001)
            return

        user = await self._authenticate(token)
        if user is None:
            await self.close(code=4001)
            return

        self.user = user
        self.user_group = f"support_user_{user.id}"
        await self.channel_layer.group_add(self.user_group, self.channel_name)
        if user.role == User.Role.ADMIN:
            await self.channel_layer.group_add("support_admin", self.channel_name)

        await self.accept()
        add_gauge("ws_connections_total", 1)
        add_gauge("ws_connections_support", 1)
        if user.role == User.Role.ADMIN:
            add_gauge("ws_connections_support_admin", 1)
        observe_event(
            "websocket_connected",
            channel="support",
            user_id=str(user.id),
            user_role=user.role,
        )

    async def disconnect(self, close_code):
        _ = close_code
        if hasattr(self, "user_group"):
            await self.channel_layer.group_discard(self.user_group, self.channel_name)
        if getattr(self, "user", None) and self.user.role == User.Role.ADMIN:
            await self.channel_layer.group_discard("support_admin", self.channel_name)
        add_gauge("ws_connections_total", -1)
        add_gauge("ws_connections_support", -1)
        if getattr(self, "user", None) and self.user.role == User.Role.ADMIN:
            add_gauge("ws_connections_support_admin", -1)
        observe_event(
            "websocket_disconnected",
            channel="support",
            user_id=str(getattr(getattr(self, "user", None), "id", "") or ""),
            close_code=int(close_code or 0),
        )

    async def receive_json(self, content, **kwargs):
        _ = content
        _ = kwargs
        # One-way push channel for ticket updates.

    async def support_event(self, event):
        await self.send_json(event["data"])

    def _extract_token(self) -> str | None:
        headers = dict(self.scope.get("headers", []))
        cookie_header = headers.get(b"cookie", b"").decode("utf-8")
        if cookie_header:
            cookies = SimpleCookie()
            cookies.load(cookie_header)
            access_cookie = cookies.get(settings.JWT_ACCESS_COOKIE_NAME)
            if access_cookie is not None:
                return access_cookie.value
        return None

    @database_sync_to_async
    def _authenticate(self, token: str) -> User | None:
        try:
            access = AccessToken(token)
            user_id = access.get("user_id")
            if not user_id:
                return None
            return User.objects.filter(id=user_id).first()
        except (InvalidToken, TokenError):
            return None
