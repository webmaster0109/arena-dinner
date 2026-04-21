from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Referral, ReferralCode, SeasonPassClaim, SeasonPassTier, claim_tier_for_user
from .serializers import ClaimTierSerializer, ReferralCodeSerializer, ReferralSerializer, SeasonPassTierSerializer


class ReferralOverviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        code = ReferralCode.get_or_create_for_user(request.user)

        referrals = Referral.objects.filter(referrer=request.user).select_related("referee")

        confirmed_count = referrals.filter(
            status__in=[Referral.Status.CONFIRMED, Referral.Status.REWARDED]
        ).count()
        pending_count = referrals.filter(status=Referral.Status.PENDING).count()

        return Response(
            {
                "referral_code": ReferralCodeSerializer(code).data,
                "referrals": ReferralSerializer(referrals, many=True).data,
                "confirmed_count": confirmed_count,
                "pending_count": pending_count,
            }
        )


class SeasonPassView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        tiers = SeasonPassTier.objects.filter(is_active=True).order_by("tier_number")
        claims = SeasonPassClaim.objects.filter(user=request.user)
        claim_map = {str(claim.tier_id): claim for claim in claims}

        payload = []
        for tier in tiers:
            claim = claim_map.get(str(tier.id))
            tier_data = SeasonPassTierSerializer(tier).data
            tier_data["claimed"] = claim is not None
            tier_data["claimed_at"] = claim.claimed_at if claim else None
            payload.append(tier_data)

        return Response({"tiers": payload})


class SeasonPassClaimView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        serializer = ClaimTierSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        tier = SeasonPassTier.objects.filter(
            id=serializer.validated_data["tier_id"],
            is_active=True,
        ).first()
        if tier is None:
            return Response(
                {"ok": False, "error": "Tier not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        ok, error = claim_tier_for_user(request.user, tier)
        if not ok:
            return Response({"ok": False, "error": error}, status=status.HTTP_400_BAD_REQUEST)

        return Response({"ok": True})
