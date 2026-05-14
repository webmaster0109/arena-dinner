import uuid

from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tournaments", "0025_tournamenttemplate_tournament_template_and_more"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="TournamentBrandingKit",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("primary_color", models.CharField(default="#f59e0b", max_length=16)),
                ("secondary_color", models.CharField(default="#0ea5e9", max_length=16)),
                ("accent_color", models.CharField(default="#22c55e", max_length=16)),
                ("logo_url", models.URLField(blank=True, null=True)),
                ("header_text", models.CharField(blank=True, max_length=120, null=True)),
                ("footer_text", models.CharField(blank=True, max_length=160, null=True)),
                ("is_enabled", models.BooleanField(default=False)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "tournament",
                    models.OneToOneField(
                        on_delete=models.deletion.CASCADE,
                        related_name="branding_kit",
                        to="tournaments.tournament",
                    ),
                ),
                (
                    "updated_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.deletion.SET_NULL,
                        related_name="updated_tournament_branding_kits",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-updated_at"],
            },
        ),
        migrations.CreateModel(
            name="TournamentSponsorSlot",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("sponsor_name", models.CharField(max_length=120)),
                ("slot_name", models.CharField(max_length=120)),
                (
                    "placement",
                    models.CharField(
                        choices=[
                            ("hero", "Hero"),
                            ("sidebar", "Sidebar"),
                            ("footer", "Footer"),
                            ("bracket", "Bracket"),
                            ("stream", "Stream Overlay"),
                        ],
                        default="sidebar",
                        max_length=16,
                    ),
                ),
                ("image_url", models.URLField()),
                ("click_url", models.URLField(blank=True, null=True)),
                ("cta_text", models.CharField(blank=True, max_length=60, null=True)),
                ("priority", models.PositiveSmallIntegerField(default=100)),
                ("is_active", models.BooleanField(default=True)),
                ("starts_at", models.DateTimeField(blank=True, null=True)),
                ("ends_at", models.DateTimeField(blank=True, null=True)),
                ("max_impressions", models.PositiveIntegerField(blank=True, null=True)),
                ("impressions_count", models.PositiveIntegerField(default=0)),
                ("clicks_count", models.PositiveIntegerField(default=0)),
                ("metadata", models.JSONField(blank=True, default=dict)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.deletion.SET_NULL,
                        related_name="created_tournament_sponsor_slots",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "tenant",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.deletion.SET_NULL,
                        related_name="sponsor_slots",
                        to="tournaments.tenant",
                    ),
                ),
                (
                    "tournament",
                    models.ForeignKey(
                        on_delete=models.deletion.CASCADE,
                        related_name="sponsor_slots",
                        to="tournaments.tournament",
                    ),
                ),
            ],
            options={
                "ordering": ["priority", "-created_at"],
            },
        ),
        migrations.CreateModel(
            name="TournamentSponsorImpression",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("fingerprint_hash", models.CharField(max_length=64)),
                ("bucket_hour", models.DateTimeField()),
                ("referrer", models.CharField(blank=True, max_length=255, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "slot",
                    models.ForeignKey(
                        on_delete=models.deletion.CASCADE,
                        related_name="impressions",
                        to="tournaments.tournamentsponsorslot",
                    ),
                ),
                (
                    "tournament",
                    models.ForeignKey(
                        on_delete=models.deletion.CASCADE,
                        related_name="sponsor_impressions",
                        to="tournaments.tournament",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=models.deletion.SET_NULL,
                        related_name="sponsor_impressions",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
        migrations.AddIndex(
            model_name="tournamentbrandingkit",
            index=models.Index(fields=["is_enabled", "-updated_at"], name="tbrand_enabled_updated_idx"),
        ),
        migrations.AddIndex(
            model_name="tournamentsponsorslot",
            index=models.Index(
                fields=["tournament", "is_active", "placement"], name="tslot_tour_active_place_idx"
            ),
        ),
        migrations.AddIndex(
            model_name="tournamentsponsorslot",
            index=models.Index(fields=["tenant", "is_active"], name="tslot_tenant_active_idx"),
        ),
        migrations.AddIndex(
            model_name="tournamentsponsorslot",
            index=models.Index(fields=["starts_at", "ends_at"], name="tslot_window_idx"),
        ),
        migrations.AddConstraint(
            model_name="tournamentsponsorslot",
            constraint=models.UniqueConstraint(
                fields=("tournament", "slot_name"),
                name="unique_sponsor_slot_name_per_tournament",
            ),
        ),
        migrations.AddIndex(
            model_name="tournamentsponsorimpression",
            index=models.Index(fields=["slot", "-created_at"], name="simp_slot_time_idx"),
        ),
        migrations.AddIndex(
            model_name="tournamentsponsorimpression",
            index=models.Index(fields=["tournament", "-created_at"], name="simp_tour_time_idx"),
        ),
        migrations.AddIndex(
            model_name="tournamentsponsorimpression",
            index=models.Index(fields=["bucket_hour"], name="simp_bucket_idx"),
        ),
        migrations.AddConstraint(
            model_name="tournamentsponsorimpression",
            constraint=models.UniqueConstraint(
                fields=("slot", "bucket_hour", "fingerprint_hash"),
                name="unique_sponsor_impression_bucket_fingerprint",
            ),
        ),
    ]
