from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("dashboards", "0008_platformsetting_facebook_auth_enabled"),
    ]

    operations = [
        migrations.AddField(
            model_name="platformsetting",
            name="withdrawal_otp_verification_enabled",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "When ON (and KYC is OFF), players must verify phone OTP before withdrawal. "
                    "When OFF, players can request withdrawal directly."
                ),
            ),
        ),
    ]
