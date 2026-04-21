from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("tournaments", "0009_prizedistribution_withdrawalrequest_and_more"),
    ]

    operations = [
        migrations.RenameField(
            model_name="paymentinvoice",
            old_name="razorpay_order_id",
            new_name="cashfree_order_id",
        ),
        migrations.RenameField(
            model_name="paymentinvoice",
            old_name="razorpay_payment_id",
            new_name="cf_payment_id",
        ),
    ]
