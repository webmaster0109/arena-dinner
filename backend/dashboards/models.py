import uuid

from django.conf import settings
from django.db import models


class PlatformSetting(models.Model):
    website_name = models.CharField(max_length=120, default="ArenaDinner")
    website_logo = models.URLField(blank=True, null=True)
    favicon_icon = models.URLField(blank=True, null=True)
    support_email = models.EmailField(blank=True, null=True)
    maintenance_mode = models.BooleanField(default=False)
    registrations_enabled = models.BooleanField(default=True)
    tournaments_visible = models.BooleanField(default=True)
    facebook_auth_enabled = models.BooleanField(default=False)
    discord_auth_enabled = models.BooleanField(default=False)
    gst_enabled = models.BooleanField(default=False)
    gst_percentage = models.DecimalField(max_digits=5, decimal_places=2, default=18)
    # KYC / withdrawal settings
    kyc_enabled = models.BooleanField(
        default=False,
        help_text=(
            "When ON players must complete PAN+Aadhaar KYC before withdrawing. "
            "When OFF players verify their phone number and request transfer to admin UPI."
        ),
    )
    withdrawal_admin_upi = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="Admin UPI ID shown to players when KYC mode is OFF (they transfer their request manually).",
    )
    withdrawal_otp_verification_enabled = models.BooleanField(
        default=False,
        help_text=(
            "When ON (and KYC is OFF), players must verify phone OTP before withdrawal. "
            "When OFF, players can request withdrawal directly."
        ),
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Platform Setting"
        verbose_name_plural = "Platform Settings"

    @classmethod
    def singleton(cls):
        setting, _ = cls.objects.get_or_create(id=1)
        return setting


class CaptaincyRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="captaincy_requests",
    )
    requested_team_name = models.CharField(max_length=120)
    requested_team_tag = models.CharField(max_length=24, blank=True, null=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_captaincy_requests",
    )
    reviewed_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["user"],
                condition=models.Q(status="pending"),
                name="unique_pending_captaincy_request_per_user",
            ),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.requested_team_name}:{self.status}"


class PlayerDashboardSnapshot(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="player_dashboard_snapshot",
    )
    active_registrations = models.IntegerField(default=0)
    team_members = models.IntegerField(default=0)
    wallet_balance = models.IntegerField(default=0)
    deposit_balance = models.IntegerField(default=0)
    winning_balance = models.IntegerField(default=0)
    total_earnings = models.IntegerField(default=0)
    payload = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]


class OrganizerDashboardSnapshot(models.Model):
    organizer = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="organizer_dashboard_snapshot",
    )
    total_entries_collected = models.IntegerField(default=0)
    prizes_distributed = models.IntegerField(default=0)
    net_revenue = models.IntegerField(default=0)
    active_tournaments = models.IntegerField(default=0)
    payload = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]


class AdminFinanceSnapshot(models.Model):
    scope = models.CharField(max_length=32, unique=True, default="global")
    platform_revenue = models.IntegerField(default=0)
    entry_fees = models.IntegerField(default=0)
    deposits = models.IntegerField(default=0)
    prize_payouts = models.IntegerField(default=0)
    withdrawals = models.IntegerField(default=0)
    refunds = models.IntegerField(default=0)
    referral_bonuses = models.IntegerField(default=0)
    organizer_collections = models.IntegerField(default=0)
    wallet_debits = models.IntegerField(default=0)
    total_count = models.IntegerField(default=0)
    pending_count = models.IntegerField(default=0)
    failed_count = models.IntegerField(default=0)
    success_count = models.IntegerField(default=0)
    payload = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]


class TournamentLeaderboardSnapshot(models.Model):
    tournament = models.OneToOneField(
        "tournaments.Tournament",
        on_delete=models.CASCADE,
        related_name="leaderboard_snapshot",
    )
    total_rows = models.IntegerField(default=0)
    payload = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]


class DailyFinanceSummary(models.Model):
    date = models.DateField(unique=True)
    deposits = models.IntegerField(default=0)
    entry_fees = models.IntegerField(default=0)
    prize_payouts = models.IntegerField(default=0)
    withdrawals = models.IntegerField(default=0)
    refunds = models.IntegerField(default=0)
    platform_revenue = models.IntegerField(default=0)
    total_count = models.IntegerField(default=0)
    pending_count = models.IntegerField(default=0)
    failed_count = models.IntegerField(default=0)
    success_count = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-date"]

    def __str__(self):
        return f"{self.date.isoformat()} revenue={self.platform_revenue}"


class PromotionalEmailCampaign(models.Model):
    class RecipientMode(models.TextChoices):
        ALL_PLAYERS = "all_players", "All Players"
        SELECTED_PLAYER = "selected_player", "Selected Player"
        FILTERED_PLAYERS = "filtered_players", "Filtered Players"

    class Status(models.TextChoices):
        SENT = "sent", "Sent"
        PARTIAL = "partial", "Partial"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="promotional_email_campaigns",
    )
    recipient_mode = models.CharField(max_length=24, choices=RecipientMode.choices)
    recipient_filters = models.JSONField(default=dict, blank=True)
    subject = models.CharField(max_length=200)
    body = models.TextField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.SENT)
    total_recipients = models.PositiveIntegerField(default=0)
    sent_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    sent_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "-created_at"], name="promo_email_camp_status_idx"),
        ]

    def __str__(self):
        return f"{self.subject} ({self.total_recipients})"


class PromotionalEmailDelivery(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    campaign = models.ForeignKey(
        PromotionalEmailCampaign,
        on_delete=models.CASCADE,
        related_name="deliveries",
    )
    recipient_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="promotional_email_deliveries",
    )
    recipient_email = models.EmailField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    failure_reason = models.TextField(blank=True, null=True)
    attempts = models.PositiveSmallIntegerField(default=1)
    sent_at = models.DateTimeField(blank=True, null=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["campaign", "status"], name="promo_email_deliv_stat_idx"),
            models.Index(fields=["recipient_email"], name="promo_email_deliv_email_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["campaign", "recipient_email"],
                name="promo_email_deliv_unique_rec",
            ),
        ]


class PromoCode(models.Model):
    class CampaignType(models.TextChoices):
        ENTRY_FEE = "entry_fee", "Entry Fee Discount"
        WALLET_TOPUP = "wallet_topup", "Wallet Top-up Discount"
        FIRST_TOPUP_BONUS = "first_topup_bonus", "First Top-up Bonus"
        REFERRAL_CAMPAIGN = "referral_campaign", "Referral Campaign"
        SEASONAL = "seasonal", "Seasonal Promo"

    class DiscountType(models.TextChoices):
        PERCENTAGE = "percentage", "Percentage"
        FIXED = "fixed", "Fixed Amount"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=32, unique=True)
    title = models.CharField(max_length=140)
    campaign_type = models.CharField(max_length=32, choices=CampaignType.choices)
    discount_type = models.CharField(max_length=16, choices=DiscountType.choices, default=DiscountType.PERCENTAGE)
    discount_value = models.PositiveIntegerField(
        default=0,
        help_text="Percentage for percentage discounts, rupees for fixed discounts.",
    )
    max_discount_amount = models.PositiveIntegerField(
        default=0,
        help_text="Optional rupee cap for percentage discounts. Zero means no cap.",
    )
    min_order_amount = models.PositiveIntegerField(
        default=0,
        help_text="Minimum order amount in rupees before this promo can apply.",
    )
    bonus_amount = models.PositiveIntegerField(
        default=0,
        help_text="Wallet bonus in rupees for first top-up/referral promos.",
    )
    total_usage_limit = models.PositiveIntegerField(default=0, help_text="Zero means unlimited.")
    per_user_limit = models.PositiveIntegerField(default=1)
    starts_at = models.DateTimeField(blank=True, null=True)
    ends_at = models.DateTimeField(blank=True, null=True)
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_promo_codes",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["is_active", "campaign_type"], name="promo_active_campaign_idx"),
            models.Index(fields=["starts_at", "ends_at"], name="promo_window_idx"),
        ]

    def save(self, *args, **kwargs):
        self.code = str(self.code or "").strip().upper()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.code} - {self.title}"


class PromoRedemption(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    promo = models.ForeignKey(PromoCode, on_delete=models.PROTECT, related_name="redemptions")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="promo_redemptions")
    transaction = models.ForeignKey(
        "tournaments.Transaction",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="promo_redemptions",
    )
    campaign_type = models.CharField(max_length=32, choices=PromoCode.CampaignType.choices)
    code = models.CharField(max_length=32)
    original_amount = models.IntegerField(default=0)
    discount_amount = models.IntegerField(default=0)
    bonus_amount = models.IntegerField(default=0)
    metadata = models.JSONField(default=dict, blank=True)
    redeemed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-redeemed_at"]
        indexes = [
            models.Index(fields=["promo", "-redeemed_at"], name="promo_red_promo_time_idx"),
            models.Index(fields=["user", "-redeemed_at"], name="promo_red_user_time_idx"),
            models.Index(fields=["code"], name="promo_red_code_idx"),
        ]


class AdminNotificationDispatch(models.Model):
    class RecipientMode(models.TextChoices):
        ALL_PLAYERS = "all_players", "All Players"
        SELECTED_PLAYER = "selected_player", "Selected Player"
        FILTERED_PLAYERS = "filtered_players", "Filtered Players"
        TOURNAMENT_PARTICIPANTS = "tournament_participants", "Tournament Participants"

    class NotificationType(models.TextChoices):
        TOURNAMENT_UPDATE = "tournament_update", "Tournament Update"
        PAYMENT_UPDATE = "payment_update", "Payment Update"
        WITHDRAWAL_UPDATE = "withdrawal_update", "Withdrawal Update"
        REFERRAL_REWARD = "referral_reward", "Referral Reward"
        GENERAL_ANNOUNCEMENT = "general_announcement", "General Announcement"
        PROMOTIONAL_OFFER = "promotional_offer", "Promotional Offer"
        ACCOUNT_ALERT = "account_alert", "Account Alert"

    class Status(models.TextChoices):
        SENT = "sent", "Sent"
        PARTIAL = "partial", "Partial"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="admin_notification_dispatches",
    )
    recipient_mode = models.CharField(max_length=32, choices=RecipientMode.choices)
    target_tournament = models.ForeignKey(
        "tournaments.Tournament",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="notification_dispatches",
    )
    recipient_filters = models.JSONField(default=dict, blank=True)
    notification_type = models.CharField(max_length=40, choices=NotificationType.choices)
    title = models.CharField(max_length=150)
    message = models.TextField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.SENT)
    total_recipients = models.PositiveIntegerField(default=0)
    sent_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    sent_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "-created_at"], name="admin_notif_disp_stat_idx"),
            models.Index(fields=["notification_type"], name="admin_notif_disp_type_idx"),
        ]


class AdminNotificationDelivery(models.Model):
    class Status(models.TextChoices):
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    dispatch = models.ForeignKey(
        AdminNotificationDispatch,
        on_delete=models.CASCADE,
        related_name="deliveries",
    )
    recipient_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="admin_notification_deliveries",
    )
    notification = models.ForeignKey(
        "tournaments.Notification",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="admin_delivery_logs",
    )
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.SENT)
    error_message = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["dispatch", "status"], name="admin_notif_deliv_stat_idx"),
            models.Index(fields=["recipient_user"], name="admin_notif_deliv_user_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["dispatch", "recipient_user"],
                name="admin_notif_disp_user_unique",
            ),
        ]


class PaymentRiskReview(models.Model):
    class RiskType(models.TextChoices):
        WITHDRAWAL = "withdrawal", "Withdrawal"
        PRIZE_PAYOUT = "prize_payout", "Prize Payout"

    class RiskLevel(models.TextChoices):
        LOW = "low", "Low"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"
        CRITICAL = "critical", "Critical"

    class Status(models.TextChoices):
        PENDING_REVIEW = "pending_review", "Pending Review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        AUTO_CLEARED = "auto_cleared", "Auto Cleared"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    risk_type = models.CharField(max_length=24, choices=RiskType.choices)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="payment_risk_reviews",
    )
    transaction = models.ForeignKey(
        "tournaments.Transaction",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="risk_reviews",
    )
    withdrawal = models.OneToOneField(
        "tournaments.WithdrawalRequest",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="risk_review",
    )
    score = models.PositiveIntegerField(default=0)
    risk_level = models.CharField(max_length=12, choices=RiskLevel.choices, default=RiskLevel.LOW)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING_REVIEW)
    signals = models.JSONField(default=dict, blank=True)
    review_note = models.TextField(blank=True, null=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_payment_risk_reviews",
    )
    reviewed_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "risk_level", "-created_at"], name="risk_status_level_time_idx"),
            models.Index(fields=["risk_type", "status"], name="risk_type_status_idx"),
            models.Index(fields=["user", "-created_at"], name="risk_user_time_idx"),
            models.Index(fields=["transaction"], name="risk_transaction_idx"),
        ]

    def __str__(self):
        return f"{self.risk_type}:{self.risk_level}:{self.status}:{self.user_id}"
