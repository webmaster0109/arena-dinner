import uuid

from django.conf import settings
from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.utils import timezone


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email: str, password: str, **extra_fields):
        if not email:
            raise ValueError("The email must be set")
        email = self.normalize_email(email)
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email: str, password: str | None = None, **extra_fields):
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        if password is None:
            raise ValueError("Users must have a password")
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email: str, password: str, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("role", User.Role.ADMIN)

        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")

        return self._create_user(email, password, **extra_fields)


class User(AbstractUser):
    class Role(models.TextChoices):
        PLAYER = "player", "Player"
        CAPTAIN = "captain", "Captain"
        ORGANIZER = "organizer", "Organizer"
        ADMIN = "admin", "Admin"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    username = models.CharField(max_length=150, unique=True)
    email = models.EmailField(unique=True)
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.PLAYER)
    class Gender(models.TextChoices):
        MALE = "male", "Male"
        FEMALE = "female", "Female"
        OTHER = "other", "Other"
        PREFER_NOT_TO_SAY = "prefer_not_to_say", "Prefer not to say"

    display_name = models.CharField(max_length=150, blank=True, null=True)
    full_name = models.CharField(max_length=200, blank=True, null=True)
    dob = models.DateField(blank=True, null=True)
    gender = models.CharField(max_length=20, choices=Gender.choices, blank=True, null=True)
    phone_number = models.CharField(max_length=20, blank=True, null=True)
    avatar_url = models.URLField(blank=True, null=True)
    bgmi_uid = models.CharField(max_length=64, blank=True, null=True)
    ff_uid = models.CharField(max_length=64, blank=True, null=True)
    google_sub = models.CharField(max_length=64, unique=True, blank=True, null=True)
    google_email = models.EmailField(blank=True, null=True)
    google_linked_at = models.DateTimeField(blank=True, null=True)
    facebook_id = models.CharField(max_length=64, unique=True, blank=True, null=True)
    facebook_email = models.EmailField(blank=True, null=True)
    facebook_linked_at = models.DateTimeField(blank=True, null=True)
    discord_id = models.CharField(max_length=64, unique=True, blank=True, null=True)
    discord_email = models.EmailField(blank=True, null=True)
    discord_linked_at = models.DateTimeField(blank=True, null=True)
    deposit_balance = models.IntegerField(default=0)
    winning_balance = models.IntegerField(default=0)
    wallet_balance = models.IntegerField(default=0)
    is_email_verified = models.BooleanField(default=False)
    email_verified_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    first_name = None
    last_name = None

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["username"]

    objects = UserManager()

    def __str__(self):
        return self.username or self.email


class WalletLedger(models.Model):
    class Direction(models.TextChoices):
        CREDIT = "credit", "Credit"
        DEBIT = "debit", "Debit"

    class Bucket(models.TextChoices):
        DEPOSIT = "deposit", "Deposit"
        WINNING = "winning", "Winning"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="wallet_ledger_entries",
    )
    direction = models.CharField(max_length=8, choices=Direction.choices)
    bucket = models.CharField(max_length=16, choices=Bucket.choices)
    amount = models.PositiveIntegerField()

    bucket_balance_before = models.IntegerField()
    bucket_balance_after = models.IntegerField()
    wallet_balance_before = models.IntegerField()
    wallet_balance_after = models.IntegerField()

    idempotency_key = models.CharField(max_length=128, unique=True, blank=True, null=True)
    external_reference = models.CharField(max_length=160, blank=True, null=True, db_index=True)
    source_model = models.CharField(max_length=80, blank=True, null=True)
    source_id = models.CharField(max_length=80, blank=True, null=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "-created_at"], name="wallet_ledger_user_date_idx"),
            models.Index(fields=["user", "bucket", "-created_at"], name="wallet_ledger_bucket_idx"),
            models.Index(fields=["direction", "-created_at"], name="wallet_ledger_direction_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(amount__gt=0),
                name="wallet_ledger_amount_positive",
            ),
        ]


class EmailOTP(models.Model):
    class Purpose(models.TextChoices):
        REGISTER = "register", "Register"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(db_index=True)
    purpose = models.CharField(max_length=32, choices=Purpose.choices)
    code_hash = models.CharField(max_length=128)
    payload = models.JSONField(default=dict, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["email", "purpose", "created_at"]),
        ]

    @property
    def is_expired(self) -> bool:
        return self.expires_at <= timezone.now()

    @property
    def is_active(self) -> bool:
        return self.consumed_at is None and not self.is_expired


class PasswordResetToken(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="password_reset_tokens")
    token_hash = models.CharField(max_length=128, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def is_expired(self) -> bool:
        return self.expires_at <= timezone.now()


class LoginDevice(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="login_devices")
    device_id = models.CharField(max_length=128)
    user_agent = models.CharField(max_length=300, blank=True, null=True)
    last_ip = models.GenericIPAddressField(blank=True, null=True)
    last_location = models.CharField(max_length=200, blank=True, null=True)
    first_seen_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-last_seen_at"]
        constraints = [
            models.UniqueConstraint(fields=["user", "device_id"], name="unique_user_device"),
        ]
