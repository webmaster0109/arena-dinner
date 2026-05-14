from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import hashlib
from io import BytesIO
from urllib import error, request

from django.conf import settings
from django.db import transaction as db_transaction
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from config.email_events import send_payment_invoice_email
from dashboards.models import PlatformSetting
from tournaments.models import PaymentInvoice, Transaction, WithdrawalRequest


@dataclass(frozen=True, slots=True)
class PaymentPricing:
    base_amount: int
    fee_percent: Decimal
    fee_amount: int
    total_amount: int


def _as_decimal(value: object, fallback: Decimal) -> Decimal:
    try:
        candidate = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return fallback
    if candidate < 0:
        return Decimal("0")
    return candidate


def payment_fee_percent() -> Decimal:
    fallback_percent = _as_decimal(getattr(settings, "PAYMENT_GST_PERCENT", "18"), Decimal("18"))
    fallback_enabled = str(getattr(settings, "PAYMENT_GST_ENABLED", "false")).strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }

    try:
        platform = PlatformSetting.singleton()
    except Exception:  # noqa: BLE001
        return fallback_percent if fallback_enabled else Decimal("0")

    if not bool(getattr(platform, "gst_enabled", False)):
        return Decimal("0")
    return _as_decimal(getattr(platform, "gst_percentage", fallback_percent), fallback_percent)


def calculate_payment_pricing(base_amount: int, fee_percent: Decimal | None = None) -> PaymentPricing:
    fee_percent = fee_percent if fee_percent is not None else payment_fee_percent()
    base_amount = int(max(0, base_amount))
    fee_decimal = (Decimal(base_amount) * fee_percent / Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    fee_amount = int(fee_decimal)
    return PaymentPricing(
        base_amount=base_amount,
        fee_percent=fee_percent,
        fee_amount=fee_amount,
        total_amount=base_amount + fee_amount,
    )


def _format_currency(value: int) -> str:
    return f"INR {int(value):,}"


def _format_paise_currency(value: int) -> str:
    return f"INR {Decimal(int(value or 0)) / Decimal('100'):,.2f}"


def _format_invoice_currency(invoice: PaymentInvoice, value: int) -> str:
    if invoice.transaction.type == Transaction.Type.DEPOSIT:
        return _format_currency(value)
    return _format_paise_currency(value)


def _invoice_number_for(tx: Transaction) -> str:
    prefix = str(getattr(settings, "PAYMENT_INVOICE_PREFIX", "INV")).strip().upper() or "INV"
    return f"{prefix}-{timezone.now():%Y%m%d}-{str(tx.id).replace('-', '')[:10].upper()}"


def _load_logo(logo_url: str | None):
    if not logo_url:
        return None
    try:
        with request.urlopen(logo_url, timeout=8) as resp:  # noqa: S310
            image_bytes = resp.read()
    except (error.URLError, error.HTTPError, TimeoutError):
        return None
    except Exception:  # noqa: BLE001
        return None
    return ImageReader(BytesIO(image_bytes))


def _render_invoice_pdf(invoice: PaymentInvoice) -> bytes:
    tx = invoice.transaction
    player = invoice.user
    tournament = invoice.tournament
    setting = PlatformSetting.singleton()
    brand_name = setting.website_name or "ArenaDinner"
    description = (
        f"Tournament Entry - {tournament.title}" if tournament else "Wallet Top-up"
    )
    show_fee_breakdown = invoice.fee_amount > 0 and invoice.fee_percent > 0

    stream = BytesIO()
    pdf = canvas.Canvas(stream, pagesize=A4)
    width, height = A4

    # Page background
    pdf.setFillColor(colors.HexColor("#F7FAFF"))
    pdf.rect(0, 0, width, height, stroke=0, fill=1)

    # Header banner
    header_height = 160
    header_bottom = height - header_height
    pdf.setFillColor(colors.HexColor("#0A1023"))
    pdf.rect(0, header_bottom, width, header_height, stroke=0, fill=1)

    pdf.setFillColor(colors.HexColor("#CDE692"))
    path = pdf.beginPath()
    path.moveTo(0, header_bottom)
    path.lineTo(170, header_bottom)
    path.lineTo(230, height)
    path.lineTo(0, height)
    path.close()
    pdf.drawPath(path, stroke=0, fill=1)

    logo_image = _load_logo(setting.website_logo)
    if logo_image is not None:
        pdf.drawImage(
            logo_image,
            24,
            height - 150,
            width=160,
            height=135,
            mask="auto",
            preserveAspectRatio=True,
            anchor="sw",
        )
    else:
        pdf.setFillColor(colors.HexColor("#0A1023"))
        pdf.circle(64, height - 78, 26, stroke=0, fill=1)
        pdf.setFillColor(colors.white)
        pdf.setFont("Helvetica-Bold", 18)
        pdf.drawCentredString(64, height - 84, brand_name[:1].upper())

    pdf.setFillColor(colors.white)
    pdf.setFont("Helvetica-Bold", 24)
    pdf.drawString(250, height - 64, "PAYMENT INVOICE")
    pdf.setFont("Helvetica", 11)
    pdf.setFillColor(colors.HexColor("#CBD5E1"))
    pdf.drawString(250, height - 84, brand_name)
    pdf.drawString(250, height - 101, "Esports Tournament & Wallet Billing")

    # Move invoice metadata panel below the header for cleaner hierarchy.
    meta_width = 240
    meta_height = 96
    meta_x = width - meta_width - 34
    meta_top = header_bottom - 16
    pdf.setFillColor(colors.HexColor("#111A34"))
    pdf.roundRect(meta_x, meta_top - meta_height, meta_width, meta_height, 8, stroke=0, fill=1)
    pdf.setFillColor(colors.HexColor("#8AA1CE"))
    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawString(meta_x + 12, meta_top - 20, "INVOICE NO")
    pdf.drawString(meta_x + 12, meta_top - 44, "PAYMENT STATUS")
    pdf.drawString(meta_x + 12, meta_top - 68, "DATE & TIME")
    pdf.setFillColor(colors.white)
    pdf.setFont("Helvetica-Bold", 8.5)
    pdf.drawRightString(meta_x + meta_width - 12, meta_top - 20, invoice.invoice_number)
    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawRightString(meta_x + meta_width - 12, meta_top - 44, invoice.payment_status.upper())
    paid_at = timezone.localtime(tx.created_at).strftime("%d %b %Y, %I:%M %p")
    pdf.drawRightString(meta_x + meta_width - 12, meta_top - 68, paid_at)

    # Player block
    y = meta_top - meta_height - 8
    pdf.setFillColor(colors.HexColor("#0F172A"))
    pdf.roundRect(34, y - 68, width - 68, 58, 8, stroke=0, fill=1)
    pdf.setFillColor(colors.HexColor("#38BDF8"))
    pdf.setFont("Helvetica-Bold", 10)
    pdf.drawString(48, y - 30, "BILLED TO")
    pdf.setFillColor(colors.white)
    pdf.setFont("Helvetica-Bold", 12)
    pdf.drawString(48, y - 50, player.display_name or player.username)
    pdf.setFont("Helvetica", 10)
    pdf.setFillColor(colors.HexColor("#CBD5E1"))
    pdf.drawString(220, y - 50, player.email)

    # Table
    table_top = y - 102
    left = 34
    right = width - 34
    table_width = right - left
    row_h = 34

    pdf.setFillColor(colors.HexColor("#0A1023"))
    pdf.rect(left, table_top - row_h, table_width, row_h, stroke=0, fill=1)
    pdf.setFont("Helvetica-Bold", 10)
    pdf.setFillColor(colors.white)
    pdf.drawString(left + 12, table_top - 22, "DESCRIPTION")
    if show_fee_breakdown:
        pdf.drawString(left + 310, table_top - 22, "BASE")
        pdf.drawString(left + 390, table_top - 22, f"GST/FEE ({invoice.fee_percent}%)")
        pdf.drawRightString(right - 12, table_top - 22, "TOTAL")
    else:
        pdf.drawRightString(right - 12, table_top - 22, "AMOUNT")

    pdf.setFillColor(colors.white)
    pdf.rect(left, table_top - row_h * 2, table_width, row_h, stroke=0, fill=1)
    pdf.setStrokeColor(colors.HexColor("#C9D4EA"))
    pdf.rect(left, table_top - row_h * 2, table_width, row_h, stroke=1, fill=0)
    pdf.setFont("Helvetica", 10)
    pdf.setFillColor(colors.HexColor("#0F172A"))
    pdf.drawString(left + 12, table_top - 56, description)
    if show_fee_breakdown:
        pdf.drawString(left + 310, table_top - 56, _format_invoice_currency(invoice, invoice.base_amount))
        pdf.drawString(left + 390, table_top - 56, _format_invoice_currency(invoice, invoice.fee_amount))
        pdf.setFont("Helvetica-Bold", 10)
        pdf.drawRightString(right - 12, table_top - 56, _format_invoice_currency(invoice, invoice.total_amount))
    else:
        pdf.setFont("Helvetica-Bold", 10)
        pdf.drawRightString(right - 12, table_top - 56, _format_invoice_currency(invoice, invoice.total_amount))

    summary_top = table_top - 120
    summary_left = left + 300
    summary_w = table_width - 300
    summary_row = 26

    summary_rows = 3 if show_fee_breakdown else 2
    pdf.setFillColor(colors.HexColor("#E5ECF9"))
    pdf.roundRect(summary_left, summary_top - summary_row * summary_rows, summary_w, summary_row * summary_rows, 6, stroke=0, fill=1)
    pdf.setFont("Helvetica", 10)
    pdf.setFillColor(colors.HexColor("#334155"))
    pdf.drawString(summary_left + 12, summary_top - 18, "Base Amount")
    if show_fee_breakdown:
        pdf.drawString(summary_left + 12, summary_top - 44, f"GST/Platform Fee ({invoice.fee_percent}%)")
        total_y = summary_top - 70
    else:
        total_y = summary_top - 44
    pdf.setFont("Helvetica-Bold", 11)
    pdf.setFillColor(colors.HexColor("#0A1023"))
    pdf.drawString(summary_left + 12, total_y, "Total Paid")

    pdf.setFont("Helvetica", 10)
    pdf.setFillColor(colors.HexColor("#1E293B"))
    pdf.drawRightString(summary_left + summary_w - 12, summary_top - 18, _format_invoice_currency(invoice, invoice.base_amount))
    if show_fee_breakdown:
        pdf.drawRightString(summary_left + summary_w - 12, summary_top - 44, _format_invoice_currency(invoice, invoice.fee_amount))
    pdf.setFont("Helvetica-Bold", 11)
    pdf.setFillColor(colors.HexColor("#0F766E"))
    pdf.drawRightString(summary_left + summary_w - 12, total_y, _format_invoice_currency(invoice, invoice.total_amount))

    # Payment metadata
    meta_top = summary_top - 110
    pdf.setFillColor(colors.HexColor("#111827"))
    pdf.roundRect(left, meta_top - 70, table_width, 60, 6, stroke=0, fill=1)
    pdf.setFillColor(colors.HexColor("#93C5FD"))
    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawString(left + 12, meta_top - 25, "PAYMENT METHOD")
    pdf.drawString(left + 180, meta_top - 25, "CASHFREE PAYMENT ID")
    pdf.drawString(left + 390, meta_top - 25, "TXN ID")
    pdf.setFillColor(colors.white)
    pdf.setFont("Helvetica", 9)
    pdf.drawString(left + 12, meta_top - 43, (invoice.payment_method or "wallet").upper())
    pdf.drawString(left + 180, meta_top - 43, invoice.cf_payment_id or tx.external_reference or "-")
    pdf.drawString(left + 390, meta_top - 43, str(tx.id)[:18])

    # Footer
    footer_y = 48
    pdf.setStrokeColor(colors.HexColor("#16E05F"))
    pdf.setLineWidth(2)
    pdf.line(0, footer_y + 20, width, footer_y + 20)
    pdf.setFont("Helvetica-Oblique", 9)
    pdf.setFillColor(colors.HexColor("#334155"))
    pdf.drawCentredString(
        width / 2,
        footer_y,
        "Thank you for your payment. Keep this invoice for your records and support requests.",
    )

    pdf.showPage()
    pdf.save()
    return stream.getvalue()


def render_payment_invoice_pdf(invoice: PaymentInvoice) -> bytes:
    return _render_invoice_pdf(invoice)


def render_wallet_statement_pdf(*, user, transactions, date_from=None, date_to=None) -> bytes:
    setting = PlatformSetting.singleton()
    brand_name = setting.website_name or "ArenaDinner"
    stream = BytesIO()
    pdf = canvas.Canvas(stream, pagesize=A4)
    width, height = A4
    margin = 34
    y = height - 48

    pdf.setFillColor(colors.HexColor("#0A1023"))
    pdf.rect(0, height - 96, width, 96, stroke=0, fill=1)
    pdf.setFillColor(colors.white)
    pdf.setFont("Helvetica-Bold", 20)
    pdf.drawString(margin, height - 42, "WALLET STATEMENT")
    pdf.setFont("Helvetica", 10)
    pdf.setFillColor(colors.HexColor("#CBD5E1"))
    pdf.drawString(margin, height - 62, brand_name)
    period = "All available transactions"
    if date_from or date_to:
        period = f"{date_from or 'start'} to {date_to or 'today'}"
    pdf.drawString(margin, height - 78, period)

    y = height - 128
    pdf.setFillColor(colors.HexColor("#0F172A"))
    pdf.roundRect(margin, y - 56, width - margin * 2, 52, 8, stroke=0, fill=1)
    pdf.setFillColor(colors.HexColor("#38BDF8"))
    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawString(margin + 12, y - 22, "ACCOUNT")
    pdf.drawString(margin + 260, y - 22, "EMAIL")
    pdf.setFillColor(colors.white)
    pdf.setFont("Helvetica", 10)
    pdf.drawString(margin + 12, y - 40, user.display_name or user.username)
    pdf.drawString(margin + 260, y - 40, user.email or "-")

    y -= 92
    headers = [("DATE", 0), ("TYPE", 92), ("STATUS", 204), ("REFERENCE", 276), ("AMOUNT", 470)]
    row_h = 25

    def draw_header(current_y):
        pdf.setFillColor(colors.HexColor("#111827"))
        pdf.rect(margin, current_y - row_h, width - margin * 2, row_h, stroke=0, fill=1)
        pdf.setFont("Helvetica-Bold", 8)
        pdf.setFillColor(colors.white)
        for label, offset in headers:
            if label == "AMOUNT":
                pdf.drawRightString(width - margin - 8, current_y - 16, label)
            else:
                pdf.drawString(margin + 8 + offset, current_y - 16, label)
        return current_y - row_h

    y = draw_header(y)
    pdf.setFont("Helvetica", 8)
    for tx in transactions:
        if y < 72:
            pdf.showPage()
            y = height - 48
            y = draw_header(y)
            pdf.setFont("Helvetica", 8)
        pdf.setFillColor(colors.white)
        pdf.rect(margin, y - row_h, width - margin * 2, row_h, stroke=0, fill=1)
        pdf.setStrokeColor(colors.HexColor("#E2E8F0"))
        pdf.rect(margin, y - row_h, width - margin * 2, row_h, stroke=1, fill=0)
        pdf.setFillColor(colors.HexColor("#0F172A"))
        pdf.drawString(margin + 8, y - 16, timezone.localtime(tx.created_at).strftime("%d %b %Y"))
        pdf.drawString(margin + 100, y - 16, tx.get_type_display()[:18])
        pdf.drawString(margin + 212, y - 16, tx.status.upper())
        pdf.drawString(margin + 284, y - 16, (tx.external_reference or str(tx.id))[:24])
        pdf.drawRightString(width - margin - 8, y - 16, _format_paise_currency(tx.amount))
        y -= row_h

    pdf.setFont("Helvetica-Oblique", 8)
    pdf.setFillColor(colors.HexColor("#64748B"))
    pdf.drawCentredString(width / 2, 36, "Generated from platform ledger records.")
    pdf.showPage()
    pdf.save()
    return stream.getvalue()


def render_payout_receipt_pdf(withdrawal: WithdrawalRequest) -> bytes:
    setting = PlatformSetting.singleton()
    brand_name = setting.website_name or "ArenaDinner"
    user = withdrawal.user
    metadata = dict(withdrawal.metadata or {})
    destination = metadata.get("payout_destination") or {}

    stream = BytesIO()
    pdf = canvas.Canvas(stream, pagesize=A4)
    width, height = A4
    margin = 42

    pdf.setFillColor(colors.HexColor("#F7FAFF"))
    pdf.rect(0, 0, width, height, stroke=0, fill=1)
    pdf.setFillColor(colors.HexColor("#0A1023"))
    pdf.rect(0, height - 132, width, 132, stroke=0, fill=1)
    pdf.setFillColor(colors.white)
    pdf.setFont("Helvetica-Bold", 22)
    pdf.drawString(margin, height - 56, "PAYOUT RECEIPT")
    pdf.setFont("Helvetica", 11)
    pdf.setFillColor(colors.HexColor("#CBD5E1"))
    pdf.drawString(margin, height - 78, brand_name)
    pdf.drawString(margin, height - 96, f"Receipt ID: WDR-{str(withdrawal.id).replace('-', '')[:12].upper()}")

    y = height - 174
    pdf.setFillColor(colors.white)
    pdf.roundRect(margin, y - 190, width - margin * 2, 190, 10, stroke=0, fill=1)
    pdf.setStrokeColor(colors.HexColor("#CBD5E1"))
    pdf.roundRect(margin, y - 190, width - margin * 2, 190, 10, stroke=1, fill=0)

    rows = [
        ("Player", user.display_name or user.username),
        ("Email", user.email or "-"),
        ("Amount", _format_paise_currency(withdrawal.amount)),
        ("Status", withdrawal.status.upper()),
        ("Requested At", timezone.localtime(withdrawal.requested_at).strftime("%d %b %Y, %I:%M %p")),
        (
            "Processed At",
            timezone.localtime(withdrawal.processed_at).strftime("%d %b %Y, %I:%M %p")
            if withdrawal.processed_at
            else "-",
        ),
        ("Payout Reference", withdrawal.payout_reference or "-"),
        ("Destination", destination.get("upi_id_masked") or destination.get("bank_account_number_masked") or "-"),
    ]

    row_y = y - 28
    for label, value in rows:
        pdf.setFillColor(colors.HexColor("#64748B"))
        pdf.setFont("Helvetica-Bold", 9)
        pdf.drawString(margin + 18, row_y, label.upper())
        pdf.setFillColor(colors.HexColor("#0F172A"))
        pdf.setFont("Helvetica", 10)
        pdf.drawString(margin + 180, row_y, str(value)[:60])
        row_y -= 22

    pdf.setFillColor(colors.HexColor("#334155"))
    pdf.setFont("Helvetica-Oblique", 9)
    pdf.drawCentredString(width / 2, 54, "Keep this payout receipt for your records and support requests.")
    pdf.showPage()
    pdf.save()
    return stream.getvalue()


def _invoice_defaults(tx: Transaction) -> dict:
    metadata = dict(tx.metadata or {})
    default_base_amount = int(tx.amount or 0)
    if tx.type == Transaction.Type.DEPOSIT:
        default_base_amount = int(Decimal(default_base_amount) / Decimal("100"))
    default_pricing = calculate_payment_pricing(default_base_amount, payment_fee_percent())
    base_amount = int(metadata.get("base_amount") or default_pricing.base_amount)
    fee_amount = int(metadata.get("fee_amount") or default_pricing.fee_amount)
    total_amount = int(metadata.get("total_amount") or (base_amount + fee_amount))
    fee_percent = _as_decimal(metadata.get("fee_percent"), payment_fee_percent())

    return {
        "user": tx.user,
        "tournament": tx.tournament,
        "invoice_number": _invoice_number_for(tx),
        "currency": str(metadata.get("currency") or "INR"),
        "base_amount": base_amount,
        "fee_percent": fee_percent,
        "fee_amount": fee_amount,
        "total_amount": total_amount,
        "payment_method": str(metadata.get("payment_method") or "wallet"),
        "payment_status": tx.status,
        "cashfree_order_id": (metadata.get("cashfree_order_id") or None),
        "cf_payment_id": (metadata.get("cf_payment_id") or tx.external_reference or None),
        "metadata": metadata,
    }


def generate_and_send_invoice_for_transaction(transaction_id: str) -> PaymentInvoice | None:
    tx = (
        Transaction.objects.select_related("user", "tournament")
        .filter(id=transaction_id)
        .first()
    )
    if tx is None:
        return None
    if tx.status != Transaction.Status.SUCCESS:
        return None
    if tx.type not in {Transaction.Type.ENTRY_FEE, Transaction.Type.DEPOSIT}:
        return None
    if tx.user.role not in {"player", "captain"}:
        return None

    defaults = _invoice_defaults(tx)

    with db_transaction.atomic():
        invoice, created = PaymentInvoice.objects.select_for_update().get_or_create(
            transaction=tx,
            defaults=defaults,
        )
        if not created:
            # Keep invoice synced with latest payment metadata while preserving invoice number.
            for field in (
                "user",
                "tournament",
                "currency",
                "base_amount",
                "fee_percent",
                "fee_amount",
                "total_amount",
                "payment_method",
                "payment_status",
                "cashfree_order_id",
                "cf_payment_id",
                "metadata",
            ):
                setattr(invoice, field, defaults[field])
            invoice.save(
                update_fields=[
                    "user",
                    "tournament",
                    "currency",
                    "base_amount",
                    "fee_percent",
                    "fee_amount",
                    "total_amount",
                    "payment_method",
                    "payment_status",
                    "cashfree_order_id",
                    "cf_payment_id",
                    "metadata",
                    "updated_at",
                ]
            )

    # Do not resend if already delivered.
    if invoice.email_status == PaymentInvoice.EmailStatus.SENT and invoice.emailed_at is not None:
        return invoice

    pdf_bytes = render_payment_invoice_pdf(invoice)
    digest = hashlib.sha256(pdf_bytes).hexdigest()
    filename = f"{invoice.invoice_number}.pdf"

    sent = send_payment_invoice_email(
        user=tx.user,
        invoice=invoice,
        transaction=tx,
        pdf_bytes=pdf_bytes,
        filename=filename,
    )

    invoice.pdf_file_name = filename
    invoice.pdf_size_bytes = len(pdf_bytes)
    invoice.pdf_sha256 = digest
    invoice.payment_status = tx.status
    if sent:
        invoice.email_status = PaymentInvoice.EmailStatus.SENT
        invoice.emailed_at = timezone.now()
        invoice.email_error = None
    else:
        invoice.email_status = PaymentInvoice.EmailStatus.FAILED
        invoice.email_error = "Invoice email delivery failed."
    invoice.save(
        update_fields=[
            "pdf_file_name",
            "pdf_size_bytes",
            "pdf_sha256",
            "payment_status",
            "email_status",
            "emailed_at",
            "email_error",
            "updated_at",
        ]
    )
    return invoice


def sync_invoice_statuses_bulk(*, lookback_days: int = 30) -> int:
    """
    Bulk-sync PaymentInvoice.payment_status from linked Transaction.status.
    Useful for periodic reconciliation jobs and avoiding per-row invoice.save() loops.
    """
    cutoff = timezone.now() - timedelta(days=max(1, int(lookback_days)))
    invoices = list(
        PaymentInvoice.objects.select_related("transaction")
        .filter(updated_at__gte=cutoff)
        .only("id", "payment_status", "updated_at", "transaction__status")
    )
    if not invoices:
        return 0

    now = timezone.now()
    dirty: list[PaymentInvoice] = []
    for invoice in invoices:
        desired_status = str(invoice.transaction.status or "")
        if desired_status and invoice.payment_status != desired_status:
            invoice.payment_status = desired_status
            invoice.updated_at = now
            dirty.append(invoice)

    if dirty:
        PaymentInvoice.objects.bulk_update(dirty, ["payment_status", "updated_at"])
    return len(dirty)
