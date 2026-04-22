from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import uuid


class Migration(migrations.Migration):
    dependencies = [
        ("kyc", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="PhoneVerification",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("phone_number", models.CharField(max_length=15)),
                ("cf_ref_id", models.CharField(blank=True, max_length=120, null=True)),
                ("status", models.CharField(
                    choices=[
                        ("pending", "Pending"),
                        ("verified", "Verified"),
                        ("expired", "Expired"),
                        ("failed", "Failed"),
                    ],
                    default="pending",
                    max_length=10,
                )),
                ("attempts", models.PositiveSmallIntegerField(default=0)),
                ("verified_at", models.DateTimeField(blank=True, null=True)),
                ("expires_at", models.DateTimeField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("user", models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name="phone_verifications",
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={"ordering": ["-created_at"]},
        ),
        migrations.AddIndex(
            model_name="phoneverification",
            index=models.Index(fields=["user", "status", "expires_at"], name="kyc_phoneve_user_id_idx"),
        ),
    ]
