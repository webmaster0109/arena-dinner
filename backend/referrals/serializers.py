from rest_framework import serializers

from .models import Referral, ReferralCode, SeasonPassClaim, SeasonPassTier


class ReferralCodeSerializer(serializers.ModelSerializer):
    user_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = ReferralCode
        fields = ["id", "user_id", "code", "total_uses", "total_rewards_earned", "created_at"]


class ReferralSerializer(serializers.ModelSerializer):
    referrer_id = serializers.UUIDField(read_only=True)
    referee_id = serializers.UUIDField(read_only=True)
    referral_code_id = serializers.UUIDField(read_only=True)
    referee = serializers.SerializerMethodField()
    milestone_claim_id = serializers.UUIDField(source="milestone_claim.id", read_only=True, allow_null=True)

    class Meta:
        model = Referral
        fields = [
            "id",
            "referrer_id",
            "referee_id",
            "referral_code_id",
            "status",
            "reward_amount",
            "created_at",
            "confirmed_at",
            "rewarded_at",
            "invalid_reason",
            "milestone_claim_id",
            "referee",
        ]

    def get_referee(self, obj):
        return {
            "username": obj.referee.username,
            "avatar_url": obj.referee.avatar_url,
            "full_name": obj.referee.full_name,
        }


class SeasonPassTierSerializer(serializers.ModelSerializer):
    class Meta:
        model = SeasonPassTier
        fields = [
            "id",
            "tier_number",
            "required_referrals",
            "reward_amount",
            "title",
            "description",
            "is_active",
            "created_at",
        ]


class SeasonPassClaimSerializer(serializers.ModelSerializer):
    tier = SeasonPassTierSerializer(read_only=True)

    class Meta:
        model = SeasonPassClaim
        fields = [
            "id",
            "tier",
            "reward_amount",
            "status",
            "cycle_index",
            "required_invites",
            "invites_count",
            "metadata",
            "claimed_at",
        ]
