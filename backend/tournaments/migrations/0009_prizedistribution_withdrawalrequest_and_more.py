import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tournaments", "0008_teamjoinrequest"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AlterField(
            model_name="transaction",
            name="type",
            field=models.CharField(
                choices=[
                    ("entry_fee", "Entry Fee"),
                    ("tournament_collection", "Tournament Collection"),
                    ("prize_payout", "Prize Payout"),
                    ("wallet_debit", "Wallet Debit"),
                    ("withdrawal", "Withdrawal"),
                    ("refund", "Refund"),
                    ("deposit", "Deposit"),
                    ("referral_bonus", "Referral Bonus"),
                ],
                max_length=32,
            ),
        ),
        migrations.CreateModel(
            name="PrizeDistribution",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("status", models.CharField(choices=[("credited", "Credited"), ("failed", "Failed")], default="credited", max_length=16)),
                ("total_distributed", models.IntegerField(default=0)),
                ("summary", models.JSONField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("credited_at", models.DateTimeField(blank=True, null=True)),
                ("match", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="prize_distribution", to="tournaments.match")),
                ("tournament", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="prize_distributions", to="tournaments.tournament")),
                ("triggered_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="triggered_prize_distributions", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.CreateModel(
            name="WithdrawalRequest",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("amount", models.IntegerField()),
                ("status", models.CharField(choices=[("pending", "Pending"), ("approved", "Approved"), ("rejected", "Rejected")], default="pending", max_length=16)),
                ("payout_reference", models.CharField(blank=True, max_length=120, null=True)),
                ("reason", models.TextField(blank=True, null=True)),
                ("metadata", models.JSONField(blank=True, default=dict)),
                ("requested_at", models.DateTimeField(auto_now_add=True)),
                ("processed_at", models.DateTimeField(blank=True, null=True)),
                ("processed_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="processed_withdrawal_requests", to=settings.AUTH_USER_MODEL)),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="withdrawal_requests", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ["-requested_at"],
            },
        ),
        migrations.CreateModel(
            name="WithdrawalAuditLog",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("from_status", models.CharField(blank=True, max_length=16, null=True)),
                ("to_status", models.CharField(max_length=16)),
                ("note", models.CharField(blank=True, max_length=255, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("actor", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="withdrawal_audit_logs", to=settings.AUTH_USER_MODEL)),
                ("withdrawal", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="audit_logs", to="tournaments.withdrawalrequest")),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.CreateModel(
            name="PrizeDistributionEntry",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("position", models.PositiveIntegerField()),
                ("amount", models.IntegerField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("distribution", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="entries", to="tournaments.prizedistribution")),
                ("team", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="prize_distribution_entries", to="tournaments.team")),
                ("transaction", models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="prize_distribution_entry", to="tournaments.transaction")),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="prize_distribution_entries", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ["position", "created_at"],
            },
        ),
        migrations.AddConstraint(
            model_name="withdrawalrequest",
            constraint=models.UniqueConstraint(
                condition=models.Q(status="pending"),
                fields=("user",),
                name="unique_pending_withdrawal_per_user",
            ),
        ),
    ]
