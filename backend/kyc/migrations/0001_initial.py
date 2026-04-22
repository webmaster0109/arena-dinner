from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import uuid


class Migration(migrations.Migration):
    initial = True

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="KYCProfile",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("status", models.CharField(
                    choices=[
                        ("not_started", "Not Started"),
                        ("pan_submitted", "PAN Submitted"),
                        ("pan_verified", "PAN Verified"),
                        ("pan_failed", "PAN Failed"),
                        ("aadhaar_otp_sent", "Aadhaar OTP Sent"),
                        ("aadhaar_submitted", "Aadhaar Submitted"),
                        ("aadhaar_verified", "Aadhaar Verified"),
                        ("aadhaar_failed", "Aadhaar Failed"),
                        ("under_review", "Under Admin Review"),
                        ("verified", "Fully Verified"),
                        ("rejected", "Rejected"),
                    ],
                    db_index=True,
                    default="not_started",
                    max_length=24,
                )),
                ("pan_number", models.CharField(blank=True, max_length=10, null=True)),
                ("pan_name", models.CharField(blank=True, max_length=150, null=True)),
                ("pan_dob", models.CharField(blank=True, max_length=20, null=True)),
                ("pan_verified_at", models.DateTimeField(blank=True, null=True)),
                ("pan_cf_ref_id", models.CharField(blank=True, max_length=120, null=True)),
                ("aadhaar_number_last4", models.CharField(blank=True, max_length=4, null=True)),
                ("aadhaar_name", models.CharField(blank=True, max_length=150, null=True)),
                ("aadhaar_dob", models.CharField(blank=True, max_length=20, null=True)),
                ("aadhaar_address", models.TextField(blank=True, null=True)),
                ("aadhaar_verified_at", models.DateTimeField(blank=True, null=True)),
                ("aadhaar_cf_ref_id", models.CharField(blank=True, max_length=120, null=True)),
                ("aadhaar_otp_ref_id", models.CharField(blank=True, max_length=120, null=True)),
                ("review_note", models.TextField(blank=True, null=True)),
                ("reviewed_at", models.DateTimeField(blank=True, null=True)),
                ("rejection_reason", models.TextField(blank=True, null=True)),
                ("rejected_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("user", models.OneToOneField(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name="kyc_profile",
                    to=settings.AUTH_USER_MODEL,
                )),
                ("reviewed_by", models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name="kyc_reviews",
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={"ordering": ["-created_at"]},
        ),
        migrations.CreateModel(
            name="KYCAuditLog",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("from_status", models.CharField(blank=True, max_length=24, null=True)),
                ("to_status", models.CharField(max_length=24)),
                ("note", models.CharField(blank=True, max_length=500, null=True)),
                ("ip_address", models.GenericIPAddressField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("kyc", models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name="audit_logs",
                    to="kyc.kycprofile",
                )),
                ("actor", models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name="kyc_audit_actions",
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={"ordering": ["-created_at"]},
        ),
    ]
