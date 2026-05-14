from django.urls import path

from .views import (
    PushNotificationConfigView,
    PushNotificationSubscribeView,
    PushNotificationTestView,
    PushNotificationUnsubscribeView,
)

urlpatterns = [
    path("config/", PushNotificationConfigView.as_view(), name="push-notifications-config"),
    path("subscribe/", PushNotificationSubscribeView.as_view(), name="push-notifications-subscribe"),
    path("unsubscribe/", PushNotificationUnsubscribeView.as_view(), name="push-notifications-unsubscribe"),
    path("test/", PushNotificationTestView.as_view(), name="push-notifications-test"),
]
