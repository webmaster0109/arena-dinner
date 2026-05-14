import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("dashboards", "0009_platformsetting_withdrawal_otp_verification_enabled"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="PromotionalEmailCampaign",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                (
                    "recipient_mode",
                    models.CharField(
                        choices=[
                            ("all_players", "All Players"),
                            ("selected_player", "Selected Player"),
                            ("filtered_players", "Filtered Players"),
                        ],
                        max_length=24,
                    ),
                ),
                ("recipient_filters", models.JSONField(blank=True, default=dict)),
                ("subject", models.CharField(max_length=200)),
                ("body", models.TextField()),
                ("status", models.CharField(choices=[("sent", "Sent"), ("partial", "Partial"), ("failed", "Failed")], default="sent", max_length=12)),
                ("total_recipients", models.PositiveIntegerField(default=0)),
                ("sent_count", models.PositiveIntegerField(default=0)),
                ("failed_count", models.PositiveIntegerField(default=0)),
                ("sent_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="promotional_email_campaigns",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.CreateModel(
            name="PromotionalEmailDelivery",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("recipient_email", models.EmailField(max_length=254)),
                ("status", models.CharField(choices=[("pending", "Pending"), ("sent", "Sent"), ("failed", "Failed")], default="pending", max_length=12)),
                ("failure_reason", models.TextField(blank=True, null=True)),
                ("attempts", models.PositiveSmallIntegerField(default=1)),
                ("sent_at", models.DateTimeField(blank=True, null=True)),
                ("metadata", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "campaign",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="deliveries",
                        to="dashboards.promotionalemailcampaign",
                    ),
                ),
                (
                    "recipient_user",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="promotional_email_deliveries",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddConstraint(
            model_name="promotionalemaildelivery",
            constraint=models.UniqueConstraint(fields=("campaign", "recipient_email"), name="promo_email_deliv_unique_rec"),
        ),
        migrations.AddIndex(
            model_name="promotionalemailcampaign",
            index=models.Index(fields=["status", "-created_at"], name="promo_email_camp_status_idx"),
        ),
        migrations.AddIndex(
            model_name="promotionalemaildelivery",
            index=models.Index(fields=["campaign", "status"], name="promo_email_deliv_stat_idx"),
        ),
        migrations.AddIndex(
            model_name="promotionalemaildelivery",
            index=models.Index(fields=["recipient_email"], name="promo_email_deliv_email_idx"),
        ),
    ]
