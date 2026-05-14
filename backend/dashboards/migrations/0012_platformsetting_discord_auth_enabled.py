from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("dashboards", "0011_admin_notification_dispatch"),
    ]

    operations = [
        migrations.AddField(
            model_name="platformsetting",
            name="discord_auth_enabled",
            field=models.BooleanField(default=False),
        ),
    ]
