from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("dashboards", "0004_platformsetting_gst_enabled_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="platformsetting",
            name="kyc_enabled",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "When ON players must complete PAN+Aadhaar KYC before withdrawing. "
                    "When OFF players verify their phone number and request transfer to admin UPI."
                ),
            ),
        ),
        migrations.AddField(
            model_name="platformsetting",
            name="withdrawal_admin_upi",
            field=models.CharField(
                blank=True,
                help_text="Admin UPI ID shown to players when KYC mode is OFF.",
                max_length=100,
                null=True,
            ),
        ),
    ]
