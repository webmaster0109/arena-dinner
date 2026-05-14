from rest_framework import serializers
from django.db import transaction as db_transaction
from django.db.models import Q
from django.utils import timezone

from accounts.serializers import ProfileSerializer

from .match_plan import (
    MatchPlanError,
    get_map_rotation_for_game,
    get_required_match_count_for_game,
    sync_tournament_match_plan,
)
from .models import (
    KillFeedEvent,
    MatchSchedule,
    MatchResult,
    Notification,
    PrizeDistribution,
    PrizeDistributionEntry,
    Team,
    RoomCodeEmailDelivery,
    RoomCodeEmailDispatch,
    ScoreEvent,
    TournamentBrandingKit,
    TournamentSponsorSlot,
    Tournament,
    TournamentTemplate,
    Registration,
    WinnerEmailDeliveryLog,
    WithdrawalRequest,
)


PRESET_TEMPLATE_CATALOG: dict[str, dict] = {
    TournamentTemplate.PresetKey.BGMI: {
        "name": "BGMI Standard Preset",
        "description": "3-map BGMI preset with squad-first payout defaults.",
        "game": Tournament.GameType.BGMI,
        "team_size": Tournament.TeamSize.SQUAD,
        "total_slots": 32,
        "approval_mode": Tournament.ApprovalMode.AUTO,
        "entry_fee": 5000,
        "prize_pool": 100000,
        "prize_distribution": {"1": 60000, "2": 25000, "3": 15000},
        "mvp_prize": 5000,
        "rules": (
            "Standard fair-play rules apply.\n"
            "Late arrivals can be marked absent after lobby lock.\n"
            "Organizer decisions require evidence for reversals."
        ),
        "rule_pack": {
            "version": "1.0",
            "sections": [
                {"title": "Lobby & Timing", "content": "Lobby details are final after lock time."},
                {"title": "Fair Play", "content": "Cheating, teaming, and exploit abuse are disqualifying."},
                {"title": "Disputes", "content": "Dispute window closes 30 minutes after each match."},
            ],
        },
    },
    TournamentTemplate.PresetKey.FREEFIRE: {
        "name": "Free Fire Marathon Preset",
        "description": "6-map Free Fire preset with broader payout split.",
        "game": Tournament.GameType.FREEFIRE,
        "team_size": Tournament.TeamSize.SQUAD,
        "total_slots": 48,
        "approval_mode": Tournament.ApprovalMode.AUTO,
        "entry_fee": 3000,
        "prize_pool": 120000,
        "prize_distribution": {"1": 65000, "2": 35000, "3": 20000},
        "mvp_prize": 3000,
        "rules": (
            "Free Fire ranked custom ruleset.\n"
            "No emulator abuse.\n"
            "Point calculations follow published leaderboard logic."
        ),
        "rule_pack": {
            "version": "1.0",
            "sections": [
                {"title": "Match Rotation", "content": "6 matches played in fixed game map rotation."},
                {"title": "Roster Lock", "content": "Roster changes are blocked after tournament starts."},
                {"title": "Evidence Policy", "content": "Clips/screenshots may be required for review."},
            ],
        },
    },
    TournamentTemplate.PresetKey.COD_MOBILE: {
        "name": "COD Mobile Championship Preset",
        "description": "3-map COD Mobile preset tuned for quick cycles.",
        "game": Tournament.GameType.COD_MOBILE,
        "team_size": Tournament.TeamSize.SQUAD,
        "total_slots": 24,
        "approval_mode": Tournament.ApprovalMode.MANUAL,
        "entry_fee": 4000,
        "prize_pool": 90000,
        "prize_distribution": {"1": 50000, "2": 25000, "3": 15000},
        "mvp_prize": 4000,
        "rules": (
            "COD Mobile BR tournament rules.\n"
            "Manual approval enabled for anti-fraud checks.\n"
            "Organizer retains adjudication authority with audit logs."
        ),
        "rule_pack": {
            "version": "1.0",
            "sections": [
                {"title": "Approval", "content": "Manual approval required before slot assignment."},
                {"title": "Competitive Integrity", "content": "Any exploit/cheat usage leads to removal."},
                {"title": "Broadcast", "content": "Organizer may stream with standard delay policy."},
            ],
        },
    },
}


def _normalize_prize_distribution(value, *, field_name: str = "prize_distribution") -> dict[str, int]:
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise serializers.ValidationError({field_name: "Must be an object mapping rank to amount."})
    normalized: dict[str, int] = {}
    for raw_rank, raw_amount in value.items():
        rank = str(raw_rank).strip()
        if not rank.isdigit() or int(rank) <= 0:
            raise serializers.ValidationError({field_name: f"Invalid payout rank '{raw_rank}'."})
        try:
            amount = int(raw_amount)
        except (TypeError, ValueError) as exc:
            raise serializers.ValidationError({field_name: f"Invalid payout amount for rank {rank}."}) from exc
        if amount < 0:
            raise serializers.ValidationError({field_name: "Payout amounts must be non-negative."})
        normalized[str(int(rank))] = amount
    return dict(sorted(normalized.items(), key=lambda item: int(item[0])))


def _validate_rule_pack_shape(value):
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise serializers.ValidationError({"rule_pack": "rule_pack must be an object."})
    sections = value.get("sections")
    if sections is not None:
        if not isinstance(sections, list):
            raise serializers.ValidationError({"rule_pack": "rule_pack.sections must be an array."})
        if len(sections) > 30:
            raise serializers.ValidationError({"rule_pack": "rule_pack.sections cannot exceed 30 entries."})
        for idx, section in enumerate(sections, start=1):
            if not isinstance(section, dict):
                raise serializers.ValidationError({"rule_pack": f"Section #{idx} must be an object."})
            title = str(section.get("title") or "").strip()
            content = str(section.get("content") or "").strip()
            if not title:
                raise serializers.ValidationError({"rule_pack": f"Section #{idx} title is required."})
            if len(title) > 140:
                raise serializers.ValidationError({"rule_pack": f"Section #{idx} title is too long."})
            if not content:
                raise serializers.ValidationError({"rule_pack": f"Section #{idx} content is required."})
            if len(content) > 3000:
                raise serializers.ValidationError({"rule_pack": f"Section #{idx} content is too long."})
    return value


class TournamentSerializer(serializers.ModelSerializer):
    template_id = serializers.UUIDField(write_only=True, required=False)
    applied_template_id = serializers.UUIDField(source="template_id", read_only=True, allow_null=True)
    tenant_id = serializers.UUIDField(read_only=True, allow_null=True)
    organizer_id = serializers.UUIDField(read_only=True)
    organizer_username = serializers.CharField(source="organizer.username", read_only=True)
    required_match_count = serializers.SerializerMethodField()
    map_rotation = serializers.SerializerMethodField()
    filled_slots = serializers.SerializerMethodField()
    branding_kit = serializers.SerializerMethodField()
    sponsor_slots = serializers.SerializerMethodField()

    class Meta:
        model = Tournament
        fields = [
            "id",
            "tenant_id",
            "organizer_id",
            "applied_template_id",
            "template_id",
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
            "flow_state",
            "paused_at",
            "resumed_at",
            "last_match_completed_at",
            "required_match_count",
            "map_rotation",
            "branding_kit",
            "sponsor_slots",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "organizer",
            "filled_slots",
            "flow_state",
            "paused_at",
            "resumed_at",
            "last_match_completed_at",
            "created_at",
            "updated_at",
        ]

    def get_required_match_count(self, obj: Tournament) -> int:
        return get_required_match_count_for_game(obj.game)

    def get_map_rotation(self, obj: Tournament) -> list[str]:
        return get_map_rotation_for_game(obj.game)

    def get_filled_slots(self, obj: Tournament) -> int:
        live_value = getattr(obj, "occupied_slots_live", None)
        if live_value is not None:
            return int(live_value)
        return Registration.objects.filter(tournament=obj).exclude(
            approval_status=Registration.ApprovalStatus.REJECTED
        ).count()

    def get_branding_kit(self, obj: Tournament) -> dict | None:
        view = self.context.get("view")
        action = getattr(view, "action", None)
        if action not in {"retrieve", "calendar"}:
            return None
        try:
            branding = obj.branding_kit
        except TournamentBrandingKit.DoesNotExist:
            branding = None
        if branding is None or not branding.is_enabled:
            return None
        return TournamentBrandingKitSerializer(branding).data

    def get_sponsor_slots(self, obj: Tournament) -> list[dict]:
        view = self.context.get("view")
        action = getattr(view, "action", None)
        if action not in {"retrieve", "calendar"}:
            return []
        now = timezone.now()
        slots = list(getattr(obj, "_prefetched_sponsor_slots", []) or [])
        if not slots and hasattr(obj, "sponsor_slots"):
            slots = list(
                obj.sponsor_slots.filter(is_active=True)
                .filter(
                    Q(starts_at__isnull=True) | Q(starts_at__lte=now),
                    Q(ends_at__isnull=True) | Q(ends_at__gt=now),
                )
                .order_by("priority", "-created_at")[:8]
            )
        if not slots:
            return []
        return TournamentSponsorSlotSerializer(slots, many=True).data

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        initial_data = getattr(self, "initial_data", None)
        if self.instance is None and isinstance(initial_data, dict) and initial_data.get("template_id"):
            for field_name in ("game", "team_size", "total_slots"):
                if field_name in self.fields:
                    self.fields[field_name].required = False

    def _resolve_template(self, template_id) -> TournamentTemplate:
        request = self.context.get("request")
        user = getattr(request, "user", None)
        queryset = TournamentTemplate.objects.select_related("organizer", "tenant").filter(
            id=template_id,
            is_active=True,
        )
        if user and user.is_authenticated and getattr(user, "role", None) == "organizer":
            queryset = queryset.filter(organizer=user)
        template = queryset.first()
        if template is None:
            raise serializers.ValidationError({"template_id": "Template not found or not accessible."})
        return template

    def _apply_template_defaults(self, attrs: dict, template: TournamentTemplate) -> dict:
        defaults = {
            "game": template.game,
            "team_size": template.team_size,
            "total_slots": template.total_slots,
            "entry_fee": template.entry_fee,
            "prize_pool": template.prize_pool,
            "prize_distribution": template.prize_distribution,
            "mvp_prize": template.mvp_prize,
            "rules": template.rules,
            "approval_mode": template.approval_mode,
        }
        for key, value in defaults.items():
            if key not in attrs or attrs.get(key) in (None, "", {}):
                attrs[key] = value
        if "description" not in attrs and template.description:
            attrs["description"] = template.description
        return attrs

    def validate(self, attrs):
        instance: Tournament | None = getattr(self, "instance", None)
        template_id = attrs.pop("template_id", None)
        if template_id:
            template = self._resolve_template(template_id)
            attrs = self._apply_template_defaults(attrs, template)
            attrs["_template"] = template

        if "prize_distribution" in attrs:
            attrs["prize_distribution"] = _normalize_prize_distribution(attrs.get("prize_distribution"))

        prize_pool = int(attrs.get("prize_pool", getattr(instance, "prize_pool", 0) if instance else 0) or 0)
        prize_distribution = attrs.get(
            "prize_distribution",
            _normalize_prize_distribution(getattr(instance, "prize_distribution", None)) if instance else {},
        )
        if prize_distribution and sum(prize_distribution.values()) > prize_pool:
            raise serializers.ValidationError(
                {"prize_distribution": "Total payout split cannot exceed prize pool."}
            )

        if instance is None:
            missing_fields = [
                field_name
                for field_name in ("game", "team_size", "total_slots")
                if attrs.get(field_name) in (None, "")
            ]
            if missing_fields:
                raise serializers.ValidationError(
                    {
                        field_name: "This field is required when template does not provide it."
                        for field_name in missing_fields
                    }
                )
            return attrs

        next_game = attrs.get("game", instance.game)
        if next_game == instance.game:
            return attrs

        has_started = instance.status in {Tournament.Status.ONGOING, Tournament.Status.COMPLETED}
        has_scored_data = MatchResult.objects.filter(match__tournament=instance).exists()
        if has_started or has_scored_data:
            raise serializers.ValidationError(
                {"game": "Game type cannot be changed after tournament has started or results exist."}
            )
        return attrs

    def create(self, validated_data):
        template: TournamentTemplate | None = validated_data.pop("_template", None)
        with db_transaction.atomic():
            if template is not None:
                validated_data["template"] = template
            tournament: Tournament = super().create(validated_data)
            try:
                sync_tournament_match_plan(tournament)
            except MatchPlanError as exc:
                raise serializers.ValidationError({"game": str(exc)}) from exc
            return tournament

    def update(self, instance, validated_data):
        with db_transaction.atomic():
            tournament: Tournament = super().update(instance, validated_data)
            try:
                sync_tournament_match_plan(tournament)
            except MatchPlanError as exc:
                raise serializers.ValidationError({"game": str(exc)}) from exc
            return tournament


class TournamentTemplateSerializer(serializers.ModelSerializer):
    organizer_id = serializers.UUIDField(read_only=True)
    tenant_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = TournamentTemplate
        fields = [
            "id",
            "organizer_id",
            "tenant_id",
            "tenant",
            "name",
            "description",
            "preset_key",
            "game",
            "team_size",
            "total_slots",
            "entry_fee",
            "prize_pool",
            "prize_distribution",
            "mvp_prize",
            "rules",
            "rule_pack",
            "payout_split_rules",
            "approval_mode",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "organizer_id",
            "tenant_id",
            "created_at",
            "updated_at",
        ]

    def validate_rule_pack(self, value):
        return _validate_rule_pack_shape(value)

    def validate_prize_distribution(self, value):
        return _normalize_prize_distribution(value)

    def validate_payout_split_rules(self, value):
        return _normalize_prize_distribution(value, field_name="payout_split_rules")

    def validate(self, attrs):
        instance: TournamentTemplate | None = getattr(self, "instance", None)
        prize_pool = int(attrs.get("prize_pool", getattr(instance, "prize_pool", 0) if instance else 0) or 0)
        prize_distribution = attrs.get(
            "prize_distribution",
            _normalize_prize_distribution(getattr(instance, "prize_distribution", None)) if instance else {},
        )
        payout_split_rules = attrs.get(
            "payout_split_rules",
            _normalize_prize_distribution(getattr(instance, "payout_split_rules", None)) if instance else {},
        )

        if prize_distribution and sum(prize_distribution.values()) > prize_pool:
            raise serializers.ValidationError(
                {"prize_distribution": "Total payout split cannot exceed prize pool."}
            )

        if payout_split_rules and sum(payout_split_rules.values()) > prize_pool:
            raise serializers.ValidationError(
                {"payout_split_rules": "Total payout split rules cannot exceed prize pool."}
            )

        if "prize_distribution" not in attrs and payout_split_rules:
            attrs["prize_distribution"] = payout_split_rules
        if "payout_split_rules" not in attrs and prize_distribution:
            attrs["payout_split_rules"] = prize_distribution

        return attrs


class TournamentCalendarQuerySerializer(serializers.Serializer):
    game = serializers.ChoiceField(
        choices=[("all", "All Games"), *Tournament.GameType.choices],
        required=False,
        default="all",
    )
    mode = serializers.ChoiceField(
        choices=[("all", "All Modes"), *Tournament.TeamSize.choices],
        required=False,
        default="all",
    )
    status = serializers.ChoiceField(
        choices=[
            ("all", "All Status"),
            (Tournament.Status.OPEN, "Registration Open"),
            (Tournament.Status.ONGOING, "Live Now"),
        ],
        required=False,
        default="all",
    )
    entry_type = serializers.ChoiceField(
        choices=[("all", "All Entry"), ("free", "Free"), ("paid", "Paid")],
        required=False,
        default="all",
    )
    search = serializers.CharField(required=False, allow_blank=True, max_length=120, trim_whitespace=True)
    organizer = serializers.CharField(required=False, allow_blank=True, max_length=120, trim_whitespace=True)
    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)

    def validate(self, attrs):
        date_from = attrs.get("date_from")
        date_to = attrs.get("date_to")
        if date_from and date_to and date_from > date_to:
            raise serializers.ValidationError({"date_to": "date_to must be greater than or equal to date_from."})
        return attrs


class TournamentCalendarSerializer(serializers.ModelSerializer):
    calendar_at = serializers.DateTimeField(read_only=True, allow_null=True)
    game_label = serializers.CharField(source="get_game_display", read_only=True)
    mode = serializers.CharField(source="team_size", read_only=True)
    mode_label = serializers.CharField(source="get_team_size_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    filled_slots = serializers.SerializerMethodField()
    organizer = serializers.SerializerMethodField()

    class Meta:
        model = Tournament
        fields = [
            "id",
            "title",
            "description",
            "game",
            "game_label",
            "status",
            "status_label",
            "mode",
            "mode_label",
            "total_slots",
            "filled_slots",
            "entry_fee",
            "prize_pool",
            "banner_url",
            "registration_deadline",
            "start_date",
            "end_date",
            "calendar_at",
            "organizer",
        ]
        read_only_fields = fields

    def get_filled_slots(self, obj: Tournament) -> int:
        live_value = getattr(obj, "occupied_slots_live", None)
        if live_value is not None:
            return int(live_value)
        return Registration.objects.filter(tournament=obj).exclude(
            approval_status=Registration.ApprovalStatus.REJECTED
        ).count()

    def get_organizer(self, obj: Tournament) -> dict:
        tenant = obj.tenant
        organizer = obj.organizer
        display_name = organizer.display_name or organizer.full_name or organizer.username
        return {
            "id": str(organizer.id),
            "username": organizer.username,
            "name": tenant.name if tenant else display_name,
            "logo_url": tenant.logo_url if tenant else organizer.avatar_url,
            "is_verified": bool(tenant.is_verified) if tenant else bool(organizer.is_email_verified),
        }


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
            "category",
            "title",
            "message",
            "action_url",
            "metadata",
            "is_read",
            "created_at",
        ]
        read_only_fields = fields


class TournamentBrandingKitSerializer(serializers.ModelSerializer):
    tournament_id = serializers.UUIDField(read_only=True)
    updated_by_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = TournamentBrandingKit
        fields = [
            "id",
            "tournament_id",
            "primary_color",
            "secondary_color",
            "accent_color",
            "logo_url",
            "header_text",
            "footer_text",
            "is_enabled",
            "updated_by_id",
            "updated_at",
            "created_at",
        ]
        read_only_fields = ["id", "tournament_id", "updated_by_id", "updated_at", "created_at"]


class TournamentSponsorSlotSerializer(serializers.ModelSerializer):
    tournament_id = serializers.UUIDField(read_only=True)
    tenant_id = serializers.UUIDField(read_only=True, allow_null=True)
    created_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    is_visible_now = serializers.SerializerMethodField()

    class Meta:
        model = TournamentSponsorSlot
        fields = [
            "id",
            "tournament_id",
            "tenant_id",
            "sponsor_name",
            "slot_name",
            "placement",
            "image_url",
            "click_url",
            "cta_text",
            "priority",
            "is_active",
            "starts_at",
            "ends_at",
            "max_impressions",
            "impressions_count",
            "clicks_count",
            "metadata",
            "created_by_id",
            "is_visible_now",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "tournament_id",
            "tenant_id",
            "impressions_count",
            "clicks_count",
            "created_by_id",
            "is_visible_now",
            "created_at",
            "updated_at",
        ]

    def validate(self, attrs):
        starts_at = attrs.get("starts_at", getattr(self.instance, "starts_at", None))
        ends_at = attrs.get("ends_at", getattr(self.instance, "ends_at", None))
        if starts_at and ends_at and starts_at >= ends_at:
            raise serializers.ValidationError({"ends_at": "ends_at must be later than starts_at."})
        max_impressions = attrs.get("max_impressions")
        if max_impressions is not None and int(max_impressions) <= 0:
            raise serializers.ValidationError({"max_impressions": "max_impressions must be greater than 0."})
        return attrs

    def get_is_visible_now(self, obj: TournamentSponsorSlot) -> bool:
        now = timezone.now()
        if not obj.is_active:
            return False
        if obj.starts_at and obj.starts_at > now:
            return False
        if obj.ends_at and obj.ends_at <= now:
            return False
        if obj.max_impressions and obj.impressions_count >= obj.max_impressions:
            return False
        return True


class SponsorImpressionTrackSerializer(serializers.Serializer):
    referrer = serializers.CharField(required=False, allow_blank=True, max_length=255, trim_whitespace=True)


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


class WinnerEmailDeliveryLogSerializer(serializers.ModelSerializer):
    tournament_id = serializers.UUIDField(read_only=True)
    distribution_id = serializers.UUIDField(read_only=True)
    distribution_entry_id = serializers.UUIDField(read_only=True)
    user_id = serializers.UUIDField(read_only=True, allow_null=True)
    username = serializers.CharField(source="user.username", read_only=True, allow_null=True)

    class Meta:
        model = WinnerEmailDeliveryLog
        fields = [
            "id",
            "tournament_id",
            "distribution_id",
            "distribution_entry_id",
            "user_id",
            "username",
            "email_to",
            "position",
            "prize_amount",
            "status",
            "attempt_count",
            "last_attempt_at",
            "sent_at",
            "failed_at",
            "last_error",
            "payload",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class RoomCodeEmailDeliverySerializer(serializers.ModelSerializer):
    dispatch_id = serializers.UUIDField(read_only=True)
    tournament_id = serializers.UUIDField(read_only=True)
    match_id = serializers.UUIDField(read_only=True, allow_null=True)
    team_id = serializers.UUIDField(read_only=True, allow_null=True)
    recipient_user_id = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta:
        model = RoomCodeEmailDelivery
        fields = [
            "id",
            "dispatch_id",
            "tournament_id",
            "match_id",
            "team_id",
            "recipient_user_id",
            "recipient_email",
            "recipient_username",
            "status",
            "attempt_count",
            "last_attempt_at",
            "sent_at",
            "failed_at",
            "error_message",
            "payload",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class RoomCodeEmailDispatchSerializer(serializers.ModelSerializer):
    tournament_id = serializers.UUIDField(read_only=True)
    match_id = serializers.UUIDField(read_only=True, allow_null=True)
    created_by_id = serializers.UUIDField(read_only=True, allow_null=True)
    created_by_username = serializers.CharField(source="created_by.username", read_only=True, allow_null=True)
    recent_deliveries = serializers.SerializerMethodField()

    class Meta:
        model = RoomCodeEmailDispatch
        fields = [
            "id",
            "tournament_id",
            "match_id",
            "created_by_id",
            "created_by_username",
            "recipient_mode",
            "recipient_filters",
            "match_number",
            "room_code",
            "room_password",
            "instructions",
            "custom_message",
            "status",
            "total_recipients",
            "sent_count",
            "failed_count",
            "sent_at",
            "created_at",
            "updated_at",
            "recent_deliveries",
        ]
        read_only_fields = fields

    def get_recent_deliveries(self, obj: RoomCodeEmailDispatch):
        rows = list(obj.deliveries.order_by("-created_at")[:8])
        return RoomCodeEmailDeliverySerializer(rows, many=True).data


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
    receipt_download_url = serializers.SerializerMethodField()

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

    def get_receipt_download_url(self, obj: WithdrawalRequest):
        return f"/api/dashboards/player/wallet/withdrawals/{obj.id}/receipt/"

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
            "receipt_download_url",
            "requested_at",
            "processed_at",
            "processed_by_id",
        ]
        read_only_fields = fields
