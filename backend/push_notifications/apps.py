from django.apps import AppConfig


class PushNotificationsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "push_notifications"

    def ready(self):
        import push_notifications.signals  # noqa: F401
