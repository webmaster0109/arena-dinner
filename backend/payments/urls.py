from django.urls import path

from .views import CashfreePayoutWebhookView, CashfreeWebhookView

urlpatterns = [
    path("cashfree/webhook/", CashfreeWebhookView.as_view(), name="payments-cashfree-webhook"),
    path(
        "cashfree/payout-webhook/",
        CashfreePayoutWebhookView.as_view(),
        name="payments-cashfree-payout-webhook",
    ),
]
