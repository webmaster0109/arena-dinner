from django.db import migrations


def seed_milestones_v2(apps, schema_editor):
    Tier = apps.get_model("referrals", "SeasonPassTier")
    targets = [
        {
            "tier_number": 1,
            "required_referrals": 3,
            "reward_amount": 1500,
            "title": "Rookie Recruit",
            "description": "Invite 3 unique users to unlock your first milestone reward.",
            "is_active": True,
        },
        {
            "tier_number": 2,
            "required_referrals": 5,
            "reward_amount": 2500,
            "title": "Amateur Shine",
            "description": "Invite 5 more unique users after level 1 to reach this milestone.",
            "is_active": True,
        },
        {
            "tier_number": 3,
            "required_referrals": 10,
            "reward_amount": 5000,
            "title": "Squad Builder",
            "description": "Invite 10 more unique users to grow your squad and rewards.",
            "is_active": True,
        },
        {
            "tier_number": 4,
            "required_referrals": 20,
            "reward_amount": 10000,
            "title": "Arena Influencer",
            "description": "Invite 20 more unique users to unlock top-tier referral rewards.",
            "is_active": True,
        },
    ]

    active_numbers = {row["tier_number"] for row in targets}
    for row in targets:
        Tier.objects.update_or_create(
            tier_number=row["tier_number"],
            defaults=row,
        )

    Tier.objects.exclude(tier_number__in=active_numbers).update(is_active=False)


class Migration(migrations.Migration):

    dependencies = [
        ("referrals", "0005_alter_seasonpassclaim_options_and_more"),
    ]

    operations = [
        migrations.RunPython(seed_milestones_v2, migrations.RunPython.noop),
    ]
