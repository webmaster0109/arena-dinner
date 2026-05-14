import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("tournaments", "0023_public_calendar_indexes"),
        ("dashboards", "0012_platformsetting_discord_auth_enabled"),
    ]

    operations = [
        migrations.CreateModel(
            name="PromoCode",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("code", models.CharField(max_length=32, unique=True)),
                ("title", models.CharField(max_length=140)),
                (
                    "campaign_type",
                    models.CharField(
                        choices=[
                            ("entry_fee", "Entry Fee Discount"),
                            ("wallet_topup", "Wallet Top-up Discount"),
                            ("first_topup_bonus", "First Top-up Bonus"),
                            ("referral_campaign", "Referral Campaign"),
                            ("seasonal", "Seasonal Promo"),
                        ],
                        max_length=32,
                    ),
                ),
                (
                    "discount_type",
                    models.CharField(
                        choices=[("percentage", "Percentage"), ("fixed", "Fixed Amount")],
                        default="percentage",
                        max_length=16,
                    ),
                ),
                (
                    "discount_value",
                    models.PositiveIntegerField(
                        default=0,
                        help_text="Percentage for percentage discounts, rupees for fixed discounts.",
                    ),
                ),
                (
                    "max_discount_amount",
                    models.PositiveIntegerField(
                        default=0,
                        help_text="Optional rupee cap for percentage discounts. Zero means no cap.",
                    ),
                ),
                (
                    "min_order_amount",
                    models.PositiveIntegerField(
                        default=0,
                        help_text="Minimum order amount in rupees before this promo can apply.",
                    ),
                ),
                (
                    "bonus_amount",
                    models.PositiveIntegerField(
                        default=0,
                        help_text="Wallet bonus in rupees for first top-up/referral promos.",
                    ),
                ),
                ("total_usage_limit", models.PositiveIntegerField(default=0, help_text="Zero means unlimited.")),
                ("per_user_limit", models.PositiveIntegerField(default=1)),
                ("starts_at", models.DateTimeField(blank=True, null=True)),
                ("ends_at", models.DateTimeField(blank=True, null=True)),
                ("is_active", models.BooleanField(default=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="created_promo_codes",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.CreateModel(
            name="PromoRedemption",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                (
                    "campaign_type",
                    models.CharField(
                        choices=[
                            ("entry_fee", "Entry Fee Discount"),
                            ("wallet_topup", "Wallet Top-up Discount"),
                            ("first_topup_bonus", "First Top-up Bonus"),
                            ("referral_campaign", "Referral Campaign"),
                            ("seasonal", "Seasonal Promo"),
                        ],
                        max_length=32,
                    ),
                ),
                ("code", models.CharField(max_length=32)),
                ("original_amount", models.IntegerField(default=0)),
                ("discount_amount", models.IntegerField(default=0)),
                ("bonus_amount", models.IntegerField(default=0)),
                ("metadata", models.JSONField(blank=True, default=dict)),
                ("redeemed_at", models.DateTimeField(auto_now_add=True)),
                (
                    "promo",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="redemptions",
                        to="dashboards.promocode",
                    ),
                ),
                (
                    "transaction",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="promo_redemptions",
                        to="tournaments.transaction",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="promo_redemptions",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-redeemed_at"],
            },
        ),
        migrations.AddIndex(
            model_name="promocode",
            index=models.Index(fields=["is_active", "campaign_type"], name="promo_active_campaign_idx"),
        ),
        migrations.AddIndex(
            model_name="promocode",
            index=models.Index(fields=["starts_at", "ends_at"], name="promo_window_idx"),
        ),
        migrations.AddIndex(
            model_name="promoredemption",
            index=models.Index(fields=["promo", "-redeemed_at"], name="promo_red_promo_time_idx"),
        ),
        migrations.AddIndex(
            model_name="promoredemption",
            index=models.Index(fields=["user", "-redeemed_at"], name="promo_red_user_time_idx"),
        ),
        migrations.AddIndex(
            model_name="promoredemption",
            index=models.Index(fields=["code"], name="promo_red_code_idx"),
        ),
    ]
