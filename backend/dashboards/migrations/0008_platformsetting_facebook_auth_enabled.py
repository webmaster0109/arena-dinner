from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("dashboards", "0007_dailyfinancesummary_adminfinancesnapshot_withdrawals_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="platformsetting",
            name="facebook_auth_enabled",
            field=models.BooleanField(default=False),
        ),
    ]
