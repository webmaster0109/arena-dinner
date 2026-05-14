from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    Referral,
    ReferralCode,
    SeasonPassClaim,
    SeasonPassTier,
    build_referral_progress,
    process_referral_milestones_for_user,
)
from .serializers import (
    ReferralCodeSerializer,
    ReferralSerializer,
    SeasonPassClaimSerializer,
    SeasonPassTierSerializer,
)


def _milestone_payload_for_user(user):
    tiers = list(SeasonPassTier.objects.filter(is_active=True).order_by("tier_number"))
    claims = (
        SeasonPassClaim.objects.filter(user=user, status=SeasonPassClaim.Status.CREDITED)
        .select_related("tier")
        .order_by("tier__tier_number")
    )
    claim_map = {str(claim.tier_id): claim for claim in claims}
    progress = build_referral_progress(user)
    current_level_id = (progress.get("current_level") or {}).get("id")

    payload: list[dict] = []
    for tier in tiers:
        claim = claim_map.get(str(tier.id))
        status = "completed" if claim else ("active" if str(tier.id) == current_level_id else "locked")
        payload.append(
            {
                **SeasonPassTierSerializer(tier).data,
                "status": status,
                "claimed": claim is not None,
                "claimed_at": claim.claimed_at if claim else None,
                "cycle_index": claim.cycle_index if claim else None,
            }
        )
    return payload


def _summary_payload(user):
    referrals = Referral.objects.filter(referrer=user)
    return {
        "total_invites": referrals.count(),
        "unique_successful_invites": referrals.filter(status__in=[Referral.Status.CONFIRMED, Referral.Status.REWARDED]).count(),
        "pending_invites": referrals.filter(status=Referral.Status.PENDING).count(),
        "invalid_invites": referrals.filter(status=Referral.Status.INVALID).count(),
    }


class ReferralOverviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        code = ReferralCode.get_or_create_for_user(request.user)
        referrals = Referral.objects.filter(referrer=request.user).select_related("referee").order_by("-created_at")
        rewards = (
            SeasonPassClaim.objects.filter(user=request.user)
            .select_related("tier")
            .order_by("-claimed_at")
        )
        progress = build_referral_progress(request.user)
        summary = _summary_payload(request.user)

        return Response(
            {
                "referral_code": ReferralCodeSerializer(code).data,
                "summary": {
                    **summary,
                    "total_rewards_earned": int(code.total_rewards_earned or 0),
                },
                "progress": progress,
                "milestones": _milestone_payload_for_user(request.user),
                "referrals": ReferralSerializer(referrals, many=True).data,
                "rewards": SeasonPassClaimSerializer(rewards, many=True).data,
                "rules": {
                    "unique_signup_required": True,
                    "counting_note": "Only unique successful signups count. Duplicate or suspicious referrals are excluded automatically.",
                },
            }
        )


class ReferralProgressView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        code = ReferralCode.get_or_create_for_user(request.user)
        summary = _summary_payload(request.user)
        return Response(
            {
                "progress": build_referral_progress(request.user),
                "summary": {
                    **summary,
                    "total_rewards_earned": int(code.total_rewards_earned or 0),
                },
                "milestones": _milestone_payload_for_user(request.user),
            }
        )


class ReferralInviteHistoryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        referrals = Referral.objects.filter(referrer=request.user).select_related("referee").order_by("-created_at")
        return Response(
            {
                "summary": _summary_payload(request.user),
                "results": ReferralSerializer(referrals, many=True).data,
            }
        )


class ReferralRewardHistoryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        code = ReferralCode.get_or_create_for_user(request.user)
        rewards = (
            SeasonPassClaim.objects.filter(user=request.user)
            .select_related("tier")
            .order_by("-claimed_at")
        )
        return Response(
            {
                "total_rewards_earned": int(code.total_rewards_earned or 0),
                "results": SeasonPassClaimSerializer(rewards, many=True).data,
            }
        )


class SeasonPassView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response({"tiers": _milestone_payload_for_user(request.user)})


class SeasonPassClaimView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        created = process_referral_milestones_for_user(request.user)
        return Response(
            {
                "ok": True,
                "auto": True,
                "credited_count": len(created),
                "detail": "Referral milestone rewards are auto-credited when target is reached.",
            }
        )
