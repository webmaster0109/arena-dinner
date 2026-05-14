from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tournaments", "0023_public_calendar_indexes"),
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
                    ("achievement_reward", "Achievement Reward"),
                    ("promo_bonus", "Promo Bonus"),
                ],
                max_length=32,
            ),
        ),
    ]
