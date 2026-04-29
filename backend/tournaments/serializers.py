from rest_framework import serializers

from accounts.serializers import ProfileSerializer

from .models import (
    KillFeedEvent,
    MatchSchedule,
    MatchResult,
    Notification,
    PrizeDistribution,
    PrizeDistributionEntry,
    Team,
    ScoreEvent,
    Tournament,
    WithdrawalRequest,
)


class TournamentSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(read_only=True, allow_null=True)
    organizer_id = serializers.UUIDField(read_only=True)
    organizer_username = serializers.CharField(source="organizer.username", read_only=True)

    class Meta:
        model = Tournament
        fields = [
            "id",
            "tenant_id",
            "organizer_id",
            "tenant",
            "organizer",
            "organizer_username",
            "title",
            "description",
            "game",
            "status",
            "team_size",
            "total_slots",
            "filled_slots",
            "entry_fee",
            "prize_pool",
            "prize_distribution",
            "mvp_prize",
            "banner_url",
            "rules",
            "registration_deadline",
            "start_date",
            "end_date",
            "is_private",
            "private_code",
            "approval_mode",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "organizer", "filled_slots", "created_at", "updated_at"]


class TeamSerializer(serializers.ModelSerializer):
    captain_profile = ProfileSerializer(source="captain", read_only=True)

    class Meta:
        model = Team
        fields = [
            "id",
            "name",
            "tag",
            "logo_url",
            "captain",
            "captain_profile",
            "tournament",
            "created_at",
        ]


class LeaderboardEntrySerializer(serializers.Serializer):
    team_id = serializers.UUIDField()
    team_name = serializers.CharField()
    kills = serializers.IntegerField()
    placement = serializers.IntegerField(allow_null=True)
    placement_points = serializers.IntegerField()
    kill_points = serializers.IntegerField()
    total_points = serializers.IntegerField()
    rank = serializers.IntegerField()
    change = serializers.ChoiceField(choices=["up", "down", "same"])


class MatchResultSerializer(serializers.ModelSerializer):
    team_name = serializers.CharField(source="team.name", read_only=True)

    class Meta:
        model = MatchResult
        fields = [
            "id",
            "match",
            "team",
            "team_name",
            "placement",
            "kills",
            "placement_points",
            "kill_points",
            "total_points",
            "updated_at",
        ]


class MatchScheduleSerializer(serializers.ModelSerializer):
    tournament_id = serializers.UUIDField(read_only=True)
    match_id = serializers.UUIDField(read_only=True)
    match_number = serializers.IntegerField(source="match.match_number", read_only=True)
    match_status = serializers.CharField(source="match.status", read_only=True)

    class Meta:
        model = MatchSchedule
        fields = [
            "id",
            "tournament_id",
            "match_id",
            "match_number",
            "match_status",
            "scheduled_at",
            "scheduled_end_at",
            "reminder_sent_24h",
            "reminder_sent_1h",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class KillFeedEventSerializer(serializers.ModelSerializer):
    tournament_id = serializers.UUIDField(read_only=True)
    attacker_team_id = serializers.UUIDField(read_only=True)
    attacker_team_name = serializers.CharField(source="attacker_team.name", read_only=True)
    created_by_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = KillFeedEvent
        fields = [
            "id",
            "tournament_id",
            "attacker_team_id",
            "attacker_team_name",
            "victim_team_name",
            "kills",
            "message",
            "created_by_id",
            "created_at",
        ]
        read_only_fields = fields


class NotificationSerializer(serializers.ModelSerializer):
    user_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = Notification
        fields = [
            "id",
            "user_id",
            "type",
            "title",
            "message",
            "is_read",
            "created_at",
        ]
        read_only_fields = fields


class PrizeDistributionEntrySerializer(serializers.ModelSerializer):
    user_id = serializers.UUIDField(read_only=True)
    username = serializers.CharField(source="user.username", read_only=True)
    team_id = serializers.UUIDField(read_only=True, allow_null=True)
    team_name = serializers.CharField(source="team.name", read_only=True, allow_null=True)
    transaction_id = serializers.UUIDField(source="transaction.id", read_only=True, allow_null=True)

    class Meta:
        model = PrizeDistributionEntry
        fields = [
            "id",
            "position",
            "amount",
            "user_id",
            "username",
            "team_id",
            "team_name",
            "transaction_id",
            "created_at",
        ]
        read_only_fields = fields


class PrizeDistributionSerializer(serializers.ModelSerializer):
    tournament_id = serializers.UUIDField(read_only=True)
    match_id = serializers.UUIDField(read_only=True)
    triggered_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    entries = PrizeDistributionEntrySerializer(many=True, read_only=True)

    class Meta:
        model = PrizeDistribution
        fields = [
            "id",
            "tournament_id",
            "match_id",
            "triggered_by_id",
            "status",
            "total_distributed",
            "summary",
            "created_at",
            "credited_at",
            "entries",
        ]
        read_only_fields = fields


class ScoreEventSerializer(serializers.ModelSerializer):
    tournament_id = serializers.UUIDField(read_only=True)
    match_id = serializers.UUIDField(read_only=True)
    team_id = serializers.UUIDField(read_only=True)
    team_name = serializers.CharField(source="team.name", read_only=True)
    created_by_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = ScoreEvent
        fields = [
            "id",
            "tournament_id",
            "match_id",
            "team_id",
            "team_name",
            "placement",
            "kills",
            "placement_points",
            "kill_points",
            "total_points",
            "version",
            "created_by_id",
            "created_at",
        ]
        read_only_fields = fields


class WithdrawalRequestSerializer(serializers.ModelSerializer):
    user_id = serializers.UUIDField(read_only=True)
    processed_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    payout_method = serializers.SerializerMethodField()
    payout_destination = serializers.SerializerMethodField()

    def get_payout_method(self, obj: WithdrawalRequest):
        payout_details = (obj.metadata or {}).get("payout_details") or {}
        method = payout_details.get("method")
        return method if method in {"upi", "bank"} else None

    def get_payout_destination(self, obj: WithdrawalRequest):
        payout_details = (obj.metadata or {}).get("payout_details") or {}
        method = payout_details.get("method")
        if method == "upi":
            return {
                "method": "upi",
                "upi_id": payout_details.get("upi_id"),
                "upi_id_masked": payout_details.get("upi_id_masked"),
            }
        if method == "bank":
            return {
                "method": "bank",
                "bank_account_name": payout_details.get("bank_account_name"),
                "bank_account_number": payout_details.get("bank_account_number"),
                "bank_account_number_masked": payout_details.get("bank_account_number_masked"),
                "bank_ifsc": payout_details.get("bank_ifsc"),
            }
        return None

    class Meta:
        model = WithdrawalRequest
        fields = [
            "id",
            "user_id",
            "amount",
            "status",
            "payout_reference",
            "reason",
            "metadata",
            "payout_method",
            "payout_destination",
            "requested_at",
            "processed_at",
            "processed_by_id",
        ]
        read_only_fields = fields
