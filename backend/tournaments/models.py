import uuid

from django.conf import settings
from django.contrib.postgres.indexes import GinIndex
from django.contrib.postgres.search import SearchVectorField
from django.db import models


class Tenant(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="owned_tenants")
    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=160, unique=True)
    logo_url = models.URLField(blank=True, null=True)
    banner_url = models.URLField(blank=True, null=True)
    primary_color = models.CharField(max_length=16, default="#f59e0b")
    description = models.TextField(blank=True, null=True)
    is_verified = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Tournament(models.Model):
    class GameType(models.TextChoices):
        BGMI = "bgmi", "BGMI"
        FREEFIRE = "freefire", "Free Fire"
        COD_MOBILE = "cod_mobile", "COD Mobile"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        OPEN = "open", "Open"
        ONGOING = "ongoing", "Ongoing"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    class TeamSize(models.TextChoices):
        SOLO = "solo", "Solo"
        DUO = "duo", "Duo"
        SQUAD = "squad", "Squad"

    class ApprovalMode(models.TextChoices):
        AUTO = "auto", "Auto"
        MANUAL = "manual", "Manual"

    class FlowState(models.TextChoices):
        NEXT_MATCH_PENDING = "next_match_pending", "Next Match Pending"
        MATCH_LIVE = "match_live", "Match Live"
        MATCH_COMPLETED = "match_completed", "Match Completed"
        PAUSED = "paused", "Paused"
        TOURNAMENT_COMPLETED = "tournament_completed", "Tournament Completed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.ForeignKey(Tenant, on_delete=models.SET_NULL, related_name="tournaments", null=True, blank=True)
    organizer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="organized_tournaments")
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True, null=True)
    game = models.CharField(max_length=20, choices=GameType.choices)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    team_size = models.CharField(max_length=10, choices=TeamSize.choices)
    total_slots = models.PositiveIntegerField()
    filled_slots = models.PositiveIntegerField(default=0)
    entry_fee = models.IntegerField(default=0)
    prize_pool = models.IntegerField(default=0)
    prize_distribution = models.JSONField(blank=True, null=True)
    mvp_prize = models.IntegerField(default=0)
    banner_url = models.URLField(blank=True, null=True)
    rules = models.TextField(blank=True, null=True)
    registration_deadline = models.DateTimeField(blank=True, null=True)
    start_date = models.DateTimeField(blank=True, null=True)
    end_date = models.DateTimeField(blank=True, null=True)
    is_private = models.BooleanField(default=False)
    private_code = models.CharField(max_length=64, blank=True, null=True)
    approval_mode = models.CharField(max_length=10, choices=ApprovalMode.choices, default=ApprovalMode.AUTO)
    flow_state = models.CharField(
        max_length=32,
        choices=FlowState.choices,
        default=FlowState.NEXT_MATCH_PENDING,
    )
    template = models.ForeignKey(
        "TournamentTemplate",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="generated_tournaments",
    )
    paused_at = models.DateTimeField(blank=True, null=True)
    resumed_at = models.DateTimeField(blank=True, null=True)
    last_match_completed_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(
                fields=["status", "game", "start_date"],
                condition=models.Q(is_private=False),
                name="tour_pub_cal_game_start_idx",
            ),
            models.Index(
                fields=["status", "registration_deadline"],
                condition=models.Q(is_private=False),
                name="tour_pub_cal_deadline_idx",
            ),
        ]

    def __str__(self):
        return self.title


class TournamentTemplate(models.Model):
    class PresetKey(models.TextChoices):
        CUSTOM = "custom", "Custom"
        BGMI = "bgmi", "BGMI"
        FREEFIRE = "freefire", "Free Fire"
        COD_MOBILE = "cod_mobile", "COD Mobile"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organizer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="tournament_templates",
    )
    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.SET_NULL,
        related_name="tournament_templates",
        null=True,
        blank=True,
    )
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, null=True)
    preset_key = models.CharField(
        max_length=20,
        choices=PresetKey.choices,
        default=PresetKey.CUSTOM,
    )
    game = models.CharField(max_length=20, choices=Tournament.GameType.choices)
    team_size = models.CharField(
        max_length=10,
        choices=Tournament.TeamSize.choices,
        default=Tournament.TeamSize.SQUAD,
    )
    total_slots = models.PositiveIntegerField(default=32)
    entry_fee = models.IntegerField(default=0)
    prize_pool = models.IntegerField(default=0)
    prize_distribution = models.JSONField(blank=True, null=True)
    mvp_prize = models.IntegerField(default=0)
    rules = models.TextField(blank=True, null=True)
    rule_pack = models.JSONField(default=dict, blank=True)
    payout_split_rules = models.JSONField(default=dict, blank=True)
    approval_mode = models.CharField(
        max_length=10,
        choices=Tournament.ApprovalMode.choices,
        default=Tournament.ApprovalMode.AUTO,
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["organizer", "tenant", "name"],
                name="unique_template_name_per_organizer_tenant",
            )
        ]
        indexes = [
            models.Index(fields=["organizer", "game", "-updated_at"], name="tmpl_org_game_updated_idx"),
            models.Index(fields=["tenant", "is_active"], name="tmpl_tenant_active_idx"),
        ]

    def __str__(self):
        return f"{self.name} ({self.get_game_display()})"


class TournamentBrandingKit(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.OneToOneField(
        Tournament,
        on_delete=models.CASCADE,
        related_name="branding_kit",
    )
    primary_color = models.CharField(max_length=16, default="#f59e0b")
    secondary_color = models.CharField(max_length=16, default="#0ea5e9")
    accent_color = models.CharField(max_length=16, default="#22c55e")
    logo_url = models.URLField(blank=True, null=True)
    header_text = models.CharField(max_length=120, blank=True, null=True)
    footer_text = models.CharField(max_length=160, blank=True, null=True)
    is_enabled = models.BooleanField(default=False)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="updated_tournament_branding_kits",
    )
    updated_at = models.DateTimeField(auto_now=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-updated_at"]
        indexes = [
            models.Index(fields=["is_enabled", "-updated_at"], name="tbrand_enabled_updated_idx"),
        ]

    def __str__(self):
        return f"branding:{self.tournament_id}"


class TournamentSponsorSlot(models.Model):
    class Placement(models.TextChoices):
        HERO = "hero", "Hero"
        SIDEBAR = "sidebar", "Sidebar"
        FOOTER = "footer", "Footer"
        BRACKET = "bracket", "Bracket"
        STREAM = "stream", "Stream Overlay"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(
        Tournament,
        on_delete=models.CASCADE,
        related_name="sponsor_slots",
    )
    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.SET_NULL,
        related_name="sponsor_slots",
        null=True,
        blank=True,
    )
    sponsor_name = models.CharField(max_length=120)
    slot_name = models.CharField(max_length=120)
    placement = models.CharField(max_length=16, choices=Placement.choices, default=Placement.SIDEBAR)
    image_url = models.URLField()
    click_url = models.URLField(blank=True, null=True)
    cta_text = models.CharField(max_length=60, blank=True, null=True)
    priority = models.PositiveSmallIntegerField(default=100)
    is_active = models.BooleanField(default=True)
    starts_at = models.DateTimeField(blank=True, null=True)
    ends_at = models.DateTimeField(blank=True, null=True)
    max_impressions = models.PositiveIntegerField(blank=True, null=True)
    impressions_count = models.PositiveIntegerField(default=0)
    clicks_count = models.PositiveIntegerField(default=0)
    metadata = models.JSONField(default=dict, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_tournament_sponsor_slots",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["priority", "-created_at"]
        indexes = [
            models.Index(fields=["tournament", "is_active", "placement"], name="tslot_tour_active_place_idx"),
            models.Index(fields=["tenant", "is_active"], name="tslot_tenant_active_idx"),
            models.Index(fields=["starts_at", "ends_at"], name="tslot_window_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["tournament", "slot_name"],
                name="unique_sponsor_slot_name_per_tournament",
            ),
        ]

    def __str__(self):
        return f"{self.tournament_id}:{self.slot_name}"


class TournamentSponsorImpression(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slot = models.ForeignKey(
        TournamentSponsorSlot,
        on_delete=models.CASCADE,
        related_name="impressions",
    )
    tournament = models.ForeignKey(
        Tournament,
        on_delete=models.CASCADE,
        related_name="sponsor_impressions",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sponsor_impressions",
    )
    fingerprint_hash = models.CharField(max_length=64)
    bucket_hour = models.DateTimeField()
    referrer = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["slot", "-created_at"], name="simp_slot_time_idx"),
            models.Index(fields=["tournament", "-created_at"], name="simp_tour_time_idx"),
            models.Index(fields=["bucket_hour"], name="simp_bucket_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["slot", "bucket_hour", "fingerprint_hash"],
                name="unique_sponsor_impression_bucket_fingerprint",
            )
        ]

    def __str__(self):
        return f"{self.slot_id}:{self.bucket_hour.isoformat()}"


class Team(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=120)
    tag = models.CharField(max_length=24, blank=True, null=True)
    logo_url = models.URLField(blank=True, null=True)
    captain = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="captained_teams")
    tournament = models.ForeignKey(Tournament, on_delete=models.SET_NULL, null=True, blank=True, related_name="teams")
    search_vector = SearchVectorField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        indexes = [
            GinIndex(fields=["search_vector"], name="team_search_vector_gin_idx"),
            models.Index(fields=["captain", "-created_at"], name="team_captain_created_idx"),
            models.Index(fields=["tournament", "name"], name="team_tournament_name_idx"),
            GinIndex(fields=["name"], name="team_name_trgm_idx", opclasses=["gin_trgm_ops"]),
        ]

    def __str__(self):
        return self.name


class TeamMember(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="team_memberships")
    in_game_name = models.CharField(max_length=120)
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["team", "user"], name="unique_team_member"),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.team_id}"


class TeamJoinInvitation(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        ACCEPTED = "accepted", "Accepted"
        DECLINED = "declined", "Declined"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="invitations")
    invited_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="team_join_invitations",
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="sent_team_join_invitations",
    )
    in_game_name = models.CharField(max_length=120)
    message = models.CharField(max_length=255, blank=True, null=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    responded_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["team", "invited_user"],
                condition=models.Q(status="pending"),
                name="unique_pending_team_invitation_per_user",
            ),
        ]

    def __str__(self):
        return f"{self.team_id}:{self.invited_user_id}:{self.status}"


class TeamJoinRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        ACCEPTED = "accepted", "Accepted"
        REJECTED = "rejected", "Rejected"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="join_requests")
    player = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="team_join_requests",
    )
    in_game_name = models.CharField(max_length=120, blank=True, null=True)
    message = models.CharField(max_length=255, blank=True, null=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_team_join_requests",
    )
    review_note = models.CharField(max_length=255, blank=True, null=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    responded_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["team", "player"],
                condition=models.Q(status="pending"),
                name="unique_pending_team_join_request_per_player",
            ),
        ]

    def __str__(self):
        return f"{self.team_id}:{self.player_id}:{self.status}"


class Registration(models.Model):
    class PaymentStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        REFUNDED = "refunded", "Refunded"

    class ApprovalStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(Tournament, on_delete=models.CASCADE, related_name="registrations")
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="registrations")
    slot_number = models.PositiveIntegerField(blank=True, null=True)
    payment_status = models.CharField(max_length=20, choices=PaymentStatus.choices, default=PaymentStatus.PENDING)
    approval_status = models.CharField(max_length=20, choices=ApprovalStatus.choices, default=ApprovalStatus.PENDING)
    registered_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["tournament", "team"], name="unique_tournament_team_registration"),
        ]


class Match(models.Model):
    class Status(models.TextChoices):
        SCHEDULED = "scheduled", "Scheduled"
        LOBBY = "lobby", "Lobby"
        IN_PROGRESS = "in_progress", "In Progress"
        COMPLETED = "completed", "Completed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(Tournament, on_delete=models.CASCADE, related_name="matches")
    match_number = models.PositiveIntegerField()
    round = models.PositiveIntegerField(default=1)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.SCHEDULED)
    scheduled_at = models.DateTimeField(blank=True, null=True)
    started_at = models.DateTimeField(blank=True, null=True)
    ended_at = models.DateTimeField(blank=True, null=True)
    map = models.CharField(max_length=64, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["match_number"]
        constraints = [
            models.UniqueConstraint(fields=["tournament", "match_number"], name="unique_tournament_match_number"),
        ]


class MatchSchedule(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(Tournament, on_delete=models.CASCADE, related_name="match_schedules")
    match = models.OneToOneField(Match, on_delete=models.CASCADE, related_name="schedule")
    scheduled_at = models.DateTimeField(db_index=True)
    scheduled_end_at = models.DateTimeField(blank=True, null=True)
    reminder_sent_24h = models.BooleanField(default=False)
    reminder_sent_1h = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["scheduled_at", "match__match_number"]
        indexes = [
            models.Index(fields=["scheduled_at"], name="ms_sched_at_idx"),
            models.Index(fields=["tournament", "scheduled_at"], name="ms_tour_sched_idx"),
            models.Index(fields=["reminder_sent_24h", "scheduled_at"], name="ms_r24_sched_idx"),
            models.Index(fields=["reminder_sent_1h", "scheduled_at"], name="ms_r1_sched_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(scheduled_end_at__isnull=True) | models.Q(scheduled_end_at__gt=models.F("scheduled_at")),
                name="ms_end_after_start_chk",
            ),
        ]

    def __str__(self):
        return f"{self.tournament_id}:{self.match_id}@{self.scheduled_at.isoformat()}"


class MatchResult(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    match = models.ForeignKey(Match, on_delete=models.CASCADE, related_name="results")
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="match_results")
    placement = models.PositiveIntegerField(blank=True, null=True)
    kills = models.PositiveIntegerField(default=0)
    placement_points = models.IntegerField(default=0)
    kill_points = models.IntegerField(default=0)
    total_points = models.IntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["match", "team"], name="unique_match_team_result"),
        ]


class ScoreEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(Tournament, on_delete=models.CASCADE, related_name="score_events")
    match = models.ForeignKey(Match, on_delete=models.CASCADE, related_name="score_events")
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="score_events")
    placement = models.PositiveIntegerField(null=True, blank=True)
    kills = models.PositiveIntegerField(default=0)
    placement_points = models.IntegerField(default=0)
    kill_points = models.IntegerField(default=0)
    total_points = models.IntegerField(default=0)
    version = models.PositiveIntegerField()
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_score_events",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["tournament", "match", "version"], name="scoreevent_tm_ver_idx"),
            models.Index(fields=["team", "-created_at"], name="scoreevent_team_time_idx"),
        ]


class KillFeedEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(Tournament, on_delete=models.CASCADE, related_name="kill_feed_events")
    attacker_team = models.ForeignKey(
        Team,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="kill_feed_attacks",
    )
    victim_team_name = models.CharField(max_length=120)
    kills = models.PositiveIntegerField(default=1)
    message = models.CharField(max_length=255)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_kill_feed_events",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class Notification(models.Model):
    class Kind(models.TextChoices):
        INFO = "info", "Info"
        TOURNAMENT = "tournament", "Tournament"
        SUCCESS = "success", "Success"
        WARNING = "warning", "Warning"
        ELIMINATION = "elimination", "Elimination"
        PRIZE = "prize", "Prize"

    class Category(models.TextChoices):
        GENERAL = "general", "General"
        TOURNAMENT_START = "tournament_start", "Tournament Start"
        PAYMENT_STATUS = "payment_status", "Payment Status"
        TICKET_REPLY = "ticket_reply", "Ticket Reply"
        WITHDRAWAL_STATUS = "withdrawal_status", "Withdrawal Status"
        MATCH_UPDATE = "match_update", "Match Update"
        REWARD = "reward", "Reward"
        ACCOUNT = "account", "Account"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    type = models.CharField(max_length=20, choices=Kind.choices)
    category = models.CharField(max_length=32, choices=Category.choices, default=Category.GENERAL)
    title = models.CharField(max_length=150)
    message = models.TextField()
    action_url = models.CharField(max_length=255, blank=True, null=True)
    metadata = models.JSONField(default=dict, blank=True)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class Transaction(models.Model):
    class Type(models.TextChoices):
        ENTRY_FEE = "entry_fee", "Entry Fee"
        TOURNAMENT_COLLECTION = "tournament_collection", "Tournament Collection"
        PRIZE_PAYOUT = "prize_payout", "Prize Payout"
        WALLET_DEBIT = "wallet_debit", "Wallet Debit"
        WITHDRAWAL = "withdrawal", "Withdrawal"
        REFUND = "refund", "Refund"
        DEPOSIT = "deposit", "Deposit"
        REFERRAL_BONUS = "referral_bonus", "Referral Bonus"
        ACHIEVEMENT_REWARD = "achievement_reward", "Achievement Reward"
        PROMO_BONUS = "promo_bonus", "Promo Bonus"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCESS = "success", "Success"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="transactions")
    tournament = models.ForeignKey(Tournament, on_delete=models.SET_NULL, null=True, blank=True, related_name="transactions")
    type = models.CharField(max_length=32, choices=Type.choices)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.SUCCESS)
    amount = models.IntegerField()
    description = models.CharField(max_length=255)
    external_reference = models.CharField(max_length=120, blank=True, null=True)
    metadata = models.JSONField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class PaymentInvoice(models.Model):
    class EmailStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    transaction = models.OneToOneField(Transaction, on_delete=models.CASCADE, related_name="invoice")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="payment_invoices")
    tournament = models.ForeignKey(
        Tournament,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="payment_invoices",
    )
    invoice_number = models.CharField(max_length=64, unique=True)
    currency = models.CharField(max_length=12, default="INR")
    base_amount = models.IntegerField()
    fee_percent = models.DecimalField(max_digits=5, decimal_places=2, default=18)
    fee_amount = models.IntegerField(default=0)
    total_amount = models.IntegerField()
    payment_method = models.CharField(max_length=20, blank=True, null=True)
    payment_status = models.CharField(max_length=16, default=Transaction.Status.SUCCESS)
    cashfree_order_id = models.CharField(max_length=80, blank=True, null=True)
    cf_payment_id = models.CharField(max_length=80, blank=True, null=True)
    pdf_file_name = models.CharField(max_length=150, blank=True, null=True)
    pdf_size_bytes = models.PositiveIntegerField(blank=True, null=True)
    pdf_sha256 = models.CharField(max_length=128, blank=True, null=True)
    email_status = models.CharField(
        max_length=16,
        choices=EmailStatus.choices,
        default=EmailStatus.PENDING,
    )
    emailed_at = models.DateTimeField(blank=True, null=True)
    email_error = models.TextField(blank=True, null=True)
    metadata = models.JSONField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class PrizeDistribution(models.Model):
    class Status(models.TextChoices):
        CREDITED = "credited", "Credited"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(Tournament, on_delete=models.CASCADE, related_name="prize_distributions")
    match = models.OneToOneField(Match, on_delete=models.CASCADE, related_name="prize_distribution")
    triggered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="triggered_prize_distributions",
    )
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.CREDITED)
    total_distributed = models.IntegerField(default=0)
    summary = models.JSONField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    credited_at = models.DateTimeField(blank=True, null=True)

    class Meta:
        ordering = ["-created_at"]


class PrizeDistributionEntry(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    distribution = models.ForeignKey(
        PrizeDistribution,
        on_delete=models.CASCADE,
        related_name="entries",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="prize_distribution_entries",
    )
    team = models.ForeignKey(Team, on_delete=models.SET_NULL, null=True, blank=True, related_name="prize_distribution_entries")
    position = models.PositiveIntegerField()
    amount = models.IntegerField()
    transaction = models.OneToOneField(
        Transaction,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="prize_distribution_entry",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["position", "created_at"]


class WithdrawalRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="withdrawal_requests",
    )
    amount = models.IntegerField()
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    payout_reference = models.CharField(max_length=120, blank=True, null=True)
    reason = models.TextField(blank=True, null=True)
    metadata = models.JSONField(default=dict, blank=True)
    requested_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(blank=True, null=True)
    processed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="processed_withdrawal_requests",
    )

    class Meta:
        ordering = ["-requested_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user"],
                condition=models.Q(status="pending"),
                name="unique_pending_withdrawal_per_user",
            ),
        ]


class WithdrawalAuditLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    withdrawal = models.ForeignKey(
        WithdrawalRequest,
        on_delete=models.CASCADE,
        related_name="audit_logs",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="withdrawal_audit_logs",
    )
    from_status = models.CharField(max_length=16, blank=True, null=True)
    to_status = models.CharField(max_length=16)
    note = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class EmailEventLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="email_event_logs",
    )
    tournament = models.ForeignKey(
        Tournament,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="email_event_logs",
    )
    event_key = models.CharField(max_length=120)
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-sent_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "tournament", "event_key"],
                condition=models.Q(tournament__isnull=False),
                name="unique_user_tournament_email_event",
            ),
            models.UniqueConstraint(
                fields=["user", "event_key"],
                condition=models.Q(tournament__isnull=True),
                name="unique_user_email_event_without_tournament",
            ),
        ]


class WinnerEmailDeliveryLog(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(
        Tournament,
        on_delete=models.CASCADE,
        related_name="winner_email_logs",
    )
    distribution = models.ForeignKey(
        PrizeDistribution,
        on_delete=models.CASCADE,
        related_name="winner_email_logs",
    )
    distribution_entry = models.OneToOneField(
        PrizeDistributionEntry,
        on_delete=models.CASCADE,
        related_name="winner_email_log",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="winner_email_logs",
    )
    event_key = models.CharField(max_length=160, unique=True)
    email_to = models.EmailField()
    position = models.PositiveSmallIntegerField()
    prize_amount = models.IntegerField(default=0)
    payload = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    attempt_count = models.PositiveIntegerField(default=0)
    last_attempt_at = models.DateTimeField(blank=True, null=True)
    sent_at = models.DateTimeField(blank=True, null=True)
    failed_at = models.DateTimeField(blank=True, null=True)
    last_error = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["tournament", "-created_at"], name="win_email_tour_time_idx"),
            models.Index(fields=["distribution", "-created_at"], name="win_email_dist_time_idx"),
            models.Index(fields=["status", "-updated_at"], name="win_email_status_time_idx"),
        ]


class RoomCodeEmailDispatch(models.Model):
    class RecipientMode(models.TextChoices):
        TEAM_CAPTAINS = "team_captains", "Team Captains"
        TEAM_PLAYERS = "team_players", "All Team Players"
        SELECTED_TEAM_CAPTAINS = "selected_team_captains", "Selected Team Captains"
        SELECTED_TEAM_PLAYERS = "selected_team_players", "Selected Team Players"
        SOLO_PLAYERS = "solo_players", "Solo Players"
        SELECTED_SOLO_PLAYERS = "selected_solo_players", "Selected Solo Players"

    class Status(models.TextChoices):
        SENT = "sent", "Sent"
        PARTIAL = "partial", "Partial"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tournament = models.ForeignKey(
        Tournament,
        on_delete=models.CASCADE,
        related_name="room_code_dispatches",
    )
    match = models.ForeignKey(
        Match,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="room_code_dispatches",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="room_code_dispatches",
    )
    recipient_mode = models.CharField(max_length=32, choices=RecipientMode.choices)
    recipient_filters = models.JSONField(default=dict, blank=True)
    match_number = models.PositiveIntegerField()
    room_code = models.CharField(max_length=80)
    room_password = models.CharField(max_length=80, blank=True, null=True)
    instructions = models.TextField(blank=True, null=True)
    custom_message = models.TextField(blank=True, null=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.SENT)
    total_recipients = models.PositiveIntegerField(default=0)
    sent_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    sent_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["tournament", "-created_at"], name="room_mail_tour_time_idx"),
            models.Index(fields=["status", "-updated_at"], name="room_mail_stat_time_idx"),
            models.Index(fields=["match_number", "-created_at"], name="room_mail_match_time_idx"),
        ]


class RoomCodeEmailDelivery(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    dispatch = models.ForeignKey(
        RoomCodeEmailDispatch,
        on_delete=models.CASCADE,
        related_name="deliveries",
    )
    tournament = models.ForeignKey(
        Tournament,
        on_delete=models.CASCADE,
        related_name="room_code_email_deliveries",
    )
    match = models.ForeignKey(
        Match,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="room_code_email_deliveries",
    )
    team = models.ForeignKey(
        Team,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="room_code_email_deliveries",
    )
    recipient_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="room_code_email_deliveries",
    )
    recipient_email = models.EmailField()
    recipient_username = models.CharField(max_length=150, blank=True, null=True)
    event_key = models.CharField(max_length=180, unique=True)
    payload = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    attempt_count = models.PositiveIntegerField(default=0)
    last_attempt_at = models.DateTimeField(blank=True, null=True)
    sent_at = models.DateTimeField(blank=True, null=True)
    failed_at = models.DateTimeField(blank=True, null=True)
    error_message = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["dispatch", "-created_at"], name="room_mail_disp_time_idx"),
            models.Index(fields=["tournament", "-created_at"], name="room_mail_del_tour_idx"),
            models.Index(fields=["status", "-updated_at"], name="room_mail_del_stat_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["dispatch", "recipient_email"],
                name="room_disp_email_unique",
            ),
        ]
