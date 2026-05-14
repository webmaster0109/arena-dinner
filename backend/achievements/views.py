from __future__ import annotations

from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User

from .services import (
    AchievementClaimError,
    build_achievement_overview,
    claim_achievement_reward,
    record_daily_check_in,
)


class IsPlayerOrCaptainRole(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.role in {User.Role.PLAYER, User.Role.CAPTAIN}
        )


class AchievementOverviewView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def get(self, request):
        return Response(build_achievement_overview(request.user))


class DailyCheckInView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request):
        created, overview = record_daily_check_in(request.user, source="dashboard")
        return Response({"checked_in": created, "overview": overview})


class AchievementClaimView(APIView):
    permission_classes = [permissions.IsAuthenticated, IsPlayerOrCaptainRole]

    def post(self, request):
        try:
            result = claim_achievement_reward(request.user, request.data.get("code"))
        except AchievementClaimError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response({**result, "overview": build_achievement_overview(request.user)})
