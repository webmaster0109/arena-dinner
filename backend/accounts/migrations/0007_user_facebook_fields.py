from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0006_user_google_link_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="facebook_id",
            field=models.CharField(blank=True, max_length=64, null=True, unique=True),
        ),
        migrations.AddField(
            model_name="user",
            name="facebook_email",
            field=models.EmailField(blank=True, max_length=254, null=True),
        ),
        migrations.AddField(
            model_name="user",
            name="facebook_linked_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
