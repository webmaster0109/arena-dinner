from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("tournaments", "0001_initial"),
    ]

    operations = [
        migrations.RenameField(
            model_name="tournament",
            old_name="per_kill_prize",
            new_name="mvp_prize",
        ),
    ]
