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
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.title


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
        SUCCESS = "success", "Success"
        WARNING = "warning", "Warning"
        ELIMINATION = "elimination", "Elimination"
        PRIZE = "prize", "Prize"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    type = models.CharField(max_length=20, choices=Kind.choices)
    title = models.CharField(max_length=150)
    message = models.TextField()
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
