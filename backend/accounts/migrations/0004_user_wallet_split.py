from django.db import migrations, models


def seed_wallet_split(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    for user in User.objects.all().iterator():
        total = int(user.wallet_balance or 0)
        user.deposit_balance = total
        user.winning_balance = 0
        user.save(update_fields=["deposit_balance", "winning_balance"])


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0003_user_phone_number"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="deposit_balance",
            field=models.IntegerField(default=0),
        ),
        migrations.AddField(
            model_name="user",
            name="winning_balance",
            field=models.IntegerField(default=0),
        ),
        migrations.RunPython(seed_wallet_split, migrations.RunPython.noop),
    ]
