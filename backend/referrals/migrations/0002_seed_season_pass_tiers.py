from django.db import migrations


def seed_tiers(apps, schema_editor):
    Tier = apps.get_model("referrals", "SeasonPassTier")

    defaults = [
        {"tier_number": 1, "required_referrals": 1, "reward_amount": 2500, "title": "Rookie Recruit", "description": "Unlock your first referral reward."},
        {"tier_number": 2, "required_referrals": 3, "reward_amount": 5000, "title": "Squad Builder", "description": "Build your referral squad and earn more."},
        {"tier_number": 3, "required_referrals": 5, "reward_amount": 10000, "title": "Arena Influencer", "description": "Top-tier referral unlock with bigger wallet credit."},
    ]

    for item in defaults:
        Tier.objects.update_or_create(
            tier_number=item["tier_number"],
            defaults=item,
        )


def reverse_seed_tiers(apps, schema_editor):
    Tier = apps.get_model("referrals", "SeasonPassTier")
    Tier.objects.filter(tier_number__in=[1, 2, 3]).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("referrals", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_tiers, reverse_seed_tiers),
    ]
