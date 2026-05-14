import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("dashboards", "0010_promotional_email_models"),
        ("tournaments", "0019_winneremaildeliverylog"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="AdminNotificationDispatch",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                (
                    "recipient_mode",
                    models.CharField(
                        choices=[
                            ("all_players", "All Players"),
                            ("selected_player", "Selected Player"),
                            ("filtered_players", "Filtered Players"),
                            ("tournament_participants", "Tournament Participants"),
                        ],
                        max_length=32,
                    ),
                ),
                ("recipient_filters", models.JSONField(blank=True, default=dict)),
                (
                    "notification_type",
                    models.CharField(
                        choices=[
                            ("tournament_update", "Tournament Update"),
                            ("payment_update", "Payment Update"),
                            ("withdrawal_update", "Withdrawal Update"),
                            ("referral_reward", "Referral Reward"),
                            ("general_announcement", "General Announcement"),
                            ("promotional_offer", "Promotional Offer"),
                            ("account_alert", "Account Alert"),
                        ],
                        max_length=40,
                    ),
                ),
                ("title", models.CharField(max_length=150)),
                ("message", models.TextField()),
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
                        related_name="admin_notification_dispatches",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "target_tournament",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="notification_dispatches",
                        to="tournaments.tournament",
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.CreateModel(
            name="AdminNotificationDelivery",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("status", models.CharField(choices=[("sent", "Sent"), ("failed", "Failed")], default="sent", max_length=12)),
                ("error_message", models.TextField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "dispatch",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="deliveries",
                        to="dashboards.adminnotificationdispatch",
                    ),
                ),
                (
                    "notification",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="admin_delivery_logs",
                        to="tournaments.notification",
                    ),
                ),
                (
                    "recipient_user",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="admin_notification_deliveries",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddConstraint(
            model_name="adminnotificationdelivery",
            constraint=models.UniqueConstraint(fields=("dispatch", "recipient_user"), name="admin_notif_disp_user_unique"),
        ),
        migrations.AddIndex(
            model_name="adminnotificationdispatch",
            index=models.Index(fields=["status", "-created_at"], name="admin_notif_disp_stat_idx"),
        ),
        migrations.AddIndex(
            model_name="adminnotificationdispatch",
            index=models.Index(fields=["notification_type"], name="admin_notif_disp_type_idx"),
        ),
        migrations.AddIndex(
            model_name="adminnotificationdelivery",
            index=models.Index(fields=["dispatch", "status"], name="admin_notif_deliv_stat_idx"),
        ),
        migrations.AddIndex(
            model_name="adminnotificationdelivery",
            index=models.Index(fields=["recipient_user"], name="admin_notif_deliv_user_idx"),
        ),
    ]
