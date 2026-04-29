from __future__ import annotations

from django.core.management.base import BaseCommand

from payments.invoicing import sync_invoice_statuses_bulk


class Command(BaseCommand):
    help = "Bulk-sync PaymentInvoice.payment_status from linked Transaction.status."

    def add_arguments(self, parser):
        parser.add_argument(
            "--lookback-days",
            dest="lookback_days",
            type=int,
            default=30,
            help="Sync invoices updated in the last N days (default: 30).",
        )

    def handle(self, *args, **options):
        lookback_days = int(options.get("lookback_days") or 30)
        updated = sync_invoice_statuses_bulk(lookback_days=lookback_days)
        self.stdout.write(self.style.SUCCESS(f"Invoices synced (bulk): {updated}"))
