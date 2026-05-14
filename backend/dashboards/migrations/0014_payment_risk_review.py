import uuid

from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tournaments", "0025_tournamenttemplate_tournament_template_and_more"),
        ("dashboards", "0013_promocode_promoredemption"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="PaymentRiskReview",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                (
                    "risk_type",
                    models.CharField(
                        choices=[("withdrawal", "Withdrawal"), ("prize_payout", "Prize Payout")],
                        max_length=24,
                    ),
                ),
                ("score", models.PositiveIntegerField(default=0)),
                (
                    "risk_level",
                    models.CharField(
                        choices=[("low", "Low"), ("medium", "Medium"), ("high", "High"), ("critical", "Critical")],
                        default="low",
                        max_length=12,
                    ),
                ),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("pending_review", "Pending Review"),
                            ("approved", "Approved"),
                            ("rejected", "Rejected"),
                            ("auto_cleared", "Auto Cleared"),
                        ],
                        default="pending_review",
                        max_length=20,
                    ),
                ),
                ("signals", models.JSONField(blank=True, default=dict)),
                ("review_note", models.TextField(blank=True, null=True)),
                ("reviewed_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "reviewed_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.deletion.SET_NULL,
                        related_name="reviewed_payment_risk_reviews",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "transaction",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.deletion.CASCADE,
                        related_name="risk_reviews",
                        to="tournaments.transaction",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=models.deletion.CASCADE,
                        related_name="payment_risk_reviews",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "withdrawal",
                    models.OneToOneField(
                        blank=True,
                        null=True,
                        on_delete=models.deletion.CASCADE,
                        related_name="risk_review",
                        to="tournaments.withdrawalrequest",
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="paymentriskreview",
            index=models.Index(
                fields=["status", "risk_level", "-created_at"], name="risk_status_level_time_idx"
            ),
        ),
        migrations.AddIndex(
            model_name="paymentriskreview",
            index=models.Index(fields=["risk_type", "status"], name="risk_type_status_idx"),
        ),
        migrations.AddIndex(
            model_name="paymentriskreview",
            index=models.Index(fields=["user", "-created_at"], name="risk_user_time_idx"),
        ),
        migrations.AddIndex(
            model_name="paymentriskreview",
            index=models.Index(fields=["transaction"], name="risk_transaction_idx"),
        ),
    ]
