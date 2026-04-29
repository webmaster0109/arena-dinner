"""
WebSocket consumer: live leaderboard feed.

URL:  ws://.../ws/lb/<tournament_id>/

Public (no auth). On connect sends a full `init` frame from the Redis ZSET,
then forwards `delta` frames pushed by the Celery task whenever scores change.

Binary frames use MessagePack encoding so the payload is compact.
"""
from __future__ import annotations

import logging
import time

import msgpack
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer

from config.observability import add_gauge, observe_event
from .leaderboard import get_full_leaderboard

logger = logging.getLogger(__name__)


class LeaderboardConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.tournament_id: str = self.scope["url_route"]["kwargs"]["tournament_id"]
        self.group_name = f"lb_{self.tournament_id}"

        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()
        add_gauge("ws_connections_total", 1)
        add_gauge("ws_connections_leaderboard", 1)
        observe_event(
            "websocket_connected",
            channel="leaderboard",
            tournament_id=str(self.tournament_id),
        )

        # Push full initial state so the client can render immediately.
        try:
            await self._send_init()
        except Exception:
            logger.exception("LeaderboardConsumer._send_init failed for %s", self.tournament_id)

    async def disconnect(self, close_code):
        await self.channel_layer.group_discard(self.group_name, self.channel_name)
        add_gauge("ws_connections_total", -1)
        add_gauge("ws_connections_leaderboard", -1)
        observe_event(
            "websocket_disconnected",
            channel="leaderboard",
            tournament_id=str(self.tournament_id),
            close_code=int(close_code or 0),
        )

    async def receive(self, text_data=None, bytes_data=None):
        # Read-only push channel — clients do not send data.
        pass

    # ------------------------------------------------------------------
    # Channel layer event handler (type: "leaderboard.delta")
    # ------------------------------------------------------------------

    async def leaderboard_delta(self, event):
        """Forward a pre-packed MessagePack frame to the WebSocket client."""
        await self.send(bytes_data=event["payload"])

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    async def _send_init(self):
        rows = await database_sync_to_async(get_full_leaderboard)(self.tournament_id)

        if not rows:
            # ZSET cold — warm it from the database.
            rows = await database_sync_to_async(self._build_from_db)()

        rows_with_change = [{**row, "ch": 0} for row in rows]
        frame = msgpack.packb(
            {
                "type": "init",
                "ts": int(time.time() * 1000),
                "rows": rows_with_change,
                "changed": [],
            },
            use_bin_type=True,
        )
        await self.send(bytes_data=frame)

    def _build_from_db(self) -> list[dict]:
        """
        Rebuild leaderboard from PostgreSQL and prime the Redis ZSET.
        Called only when ZSET is cold (first connect or after invalidation).
        """
        from django.db.models import F, Q, Sum

        from .leaderboard import update_team_score
        from .models import Registration, Tournament

        try:
            tournament = Tournament.objects.get(id=self.tournament_id)
        except Tournament.DoesNotExist:
            return []

        filter_q = Q(team__match_results__match__tournament=tournament)
        rows_qs = (
            Registration.objects.filter(
                tournament=tournament,
                approval_status="approved",
                payment_status="paid",
            )
            .values("team_id", team_name=F("team__name"))
            .annotate(
                kills=Sum("team__match_results__kills", filter=filter_q),
                placement_points=Sum("team__match_results__placement_points", filter=filter_q),
                kill_points=Sum("team__match_results__kill_points", filter=filter_q),
                total_points=Sum("team__match_results__total_points", filter=filter_q),
            )
        )

        sorted_rows = sorted(
            rows_qs,
            key=lambda x: ((x["total_points"] or 0) * 1000 + (x["kills"] or 0)),
            reverse=True,
        )

        result: list[dict] = []
        for rank, row in enumerate(sorted_rows, start=1):
            team_id = str(row["team_id"])
            team_name = row["team_name"] or "Unknown"
            kills = row["kills"] or 0
            placement_pts = row["placement_points"] or 0
            kill_pts = row["kill_points"] or 0
            total_pts = row["total_points"] or 0

            update_team_score(
                tournament_id=self.tournament_id,
                team_id=team_id,
                team_name=team_name,
                kills=kills,
                placement_pts=placement_pts,
                kill_pts=kill_pts,
                total_pts=total_pts,
            )

            result.append({
                "id": team_id,
                "n": team_name,
                "r": rank,
                "k": kills,
                "pp": placement_pts,
                "kp": kill_pts,
                "tp": total_pts,
            })

        return result
