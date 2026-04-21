from rest_framework import serializers

from .models import Referral, ReferralCode, SeasonPassTier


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
            "referee",
        ]

    def get_referee(self, obj):
        return {
            "username": obj.referee.username,
            "avatar_url": obj.referee.avatar_url,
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


class ClaimTierSerializer(serializers.Serializer):
    tier_id = serializers.UUIDField()
