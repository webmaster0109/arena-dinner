from django.conf import settings
from django.utils import timezone

from .emailing import EmailAttachment, send_email


def get_website_name() -> str:
    try:
        from dashboards.models import PlatformSetting

        value = PlatformSetting.singleton().website_name
        if value:
            return value
    except Exception:  # noqa: BLE001
        pass
    return "ArenaDinner"


def _wrap_email(title: str, body_html: str) -> str:
    website_name = get_website_name()
    return f"""
    <div style="font-family:Arial,sans-serif;max-width:680px;margin:0 auto;background:#0a0f2e;color:#e2e8f0;border:1px solid #1e2a5a;border-radius:12px;overflow:hidden;">
      <div style="padding:20px 24px;background:#11183c;border-bottom:1px solid #1e2a5a;">
        <h1 style="margin:0;color:#facc15;font-size:22px;">{website_name}</h1>
      </div>
      <div style="padding:24px;">
        <h2 style="margin:0 0 12px;color:#ffffff;font-size:20px;">{title}</h2>
        {body_html}
      </div>
      <div style="padding:16px 24px;border-top:1px solid #1e2a5a;color:#94a3b8;font-size:12px;">
        All rights reserved ©{timezone.now().strftime("%Y")} {website_name}
      </div>
    </div>
    """


def send_registration_otp_email(email: str, otp_code: str, expires_minutes: int):
    website_name = get_website_name()
    body = f"""
    <p style="margin:0 0 14px;">Use this OTP to verify your {website_name} account:</p>
    <div style="margin:0 0 16px;padding:14px 18px;background:#11183c;border:1px solid #2b3a74;border-radius:8px;display:inline-block;font-size:24px;letter-spacing:6px;color:#facc15;font-weight:700;">
      {otp_code}
    </div>
    <p style="margin:0;color:#94a3b8;">This OTP expires in {expires_minutes} minutes.</p>
    """
    return send_email(
        to_emails=email,
        subject=f"Verify your {website_name} account",
        html=_wrap_email("Account Verification OTP", body),
    )


def send_welcome_email(user):
    website_name = get_website_name()
    dashboard_url = f"{settings.APP_BASE_URL}/dashboard"
    body = f"""
    <p style="margin:0 0 14px;">Hi <strong>{user.username}</strong>, welcome to {website_name}.</p>
    <p style="margin:0 0 18px;">Your account is verified. Complete your profile and start joining tournaments.</p>
    <a href="{dashboard_url}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#f59e0b;color:#111827;text-decoration:none;font-weight:700;">
      Complete Profile
    </a>
    """
    return send_email(
        to_emails=user.email,
        subject=f"Welcome to {website_name}",
        html=_wrap_email("Welcome!", body),
    )


def send_password_reset_email(user, reset_url: str, expires_minutes: int):
    website_name = get_website_name()
    body = f"""
    <p style="margin:0 0 14px;">Hi <strong>{user.username}</strong>, we received a password reset request.</p>
    <p style="margin:0 0 16px;">
      <a href="{reset_url}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#06b6d4;color:#111827;text-decoration:none;font-weight:700;">
        Reset Password
      </a>
    </p>
    <p style="margin:0;color:#94a3b8;">This secure link expires in {expires_minutes} minutes.</p>
    """
    return send_email(
        to_emails=user.email,
        subject=f"Reset your {website_name} password",
        html=_wrap_email("Password Reset", body),
    )


def send_new_device_alert_email(user, *, ip_address: str, location: str, user_agent: str):
    body = f"""
    <p style="margin:0 0 14px;">Hi <strong>{user.username}</strong>, a new device signed in to your account.</p>
    <p style="margin:0 0 6px;"><strong>IP:</strong> {ip_address or "Unknown"}</p>
    <p style="margin:0 0 6px;"><strong>Location:</strong> {location or "Unknown location"}</p>
    <p style="margin:0 0 16px;"><strong>Device:</strong> {user_agent or "Unknown user agent"}</p>
    <p style="margin:0;color:#fca5a5;">If this wasn't you, reset your password immediately.</p>
    """
    return send_email(
        to_emails=user.email,
        subject="Security alert: new login detected",
        html=_wrap_email("New Device Login", body),
    )


def send_tournament_registration_confirmed_email(
    *,
    user,
    tournament,
    team_name: str,
    registration_id: str,
    bracket_url: str,
    schedule_label: str,
    entry_fee: int,
    transaction_id: str | None,
    payment_reference: str | None,
):
    receipt_lines = [
        f"<p style='margin:0 0 6px;'><strong>Team:</strong> {team_name}</p>",
        f"<p style='margin:0 0 6px;'><strong>Tournament:</strong> {tournament.title}</p>",
        f"<p style='margin:0 0 6px;'><strong>Registration ID:</strong> {registration_id}</p>",
        f"<p style='margin:0 0 6px;'><strong>Match Schedule:</strong> {schedule_label}</p>",
        f"<p style='margin:0 0 6px;'><strong>Entry Fee:</strong> ₹{entry_fee}</p>",
    ]
    if transaction_id:
        receipt_lines.append(f"<p style='margin:0 0 6px;'><strong>Transaction ID:</strong> {transaction_id}</p>")
    if payment_reference:
        receipt_lines.append(
            f"<p style='margin:0 0 6px;'><strong>Payment Ref:</strong> {payment_reference}</p>"
        )

    body = f"""
    <p style="margin:0 0 14px;">Hi <strong>{user.username}</strong>, your team is registered successfully.</p>
    {''.join(receipt_lines)}
    <p style="margin:12px 0 0;">
      <a href="{bracket_url}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#f59e0b;color:#111827;text-decoration:none;font-weight:700;">
        View Bracket
      </a>
    </p>
    """
    return send_email(
        to_emails=user.email,
        subject=f"Registration confirmed: {tournament.title}",
        html=_wrap_email("Tournament Registration Confirmed", body),
    )


def send_tournament_start_reminder_email(*, user, tournament, hours_left: int):
    label = "24 hours" if hours_left == 24 else "1 hour"
    detail_url = f"{settings.APP_BASE_URL}/tournaments/{tournament.id}"
    schedule = tournament.start_date.strftime("%d %b %Y, %I:%M %p") if tournament.start_date else "TBD"
    body = f"""
    <p style="margin:0 0 14px;">Hi <strong>{user.username}</strong>, your tournament starts in {label}.</p>
    <p style="margin:0 0 6px;"><strong>Tournament:</strong> {tournament.title}</p>
    <p style="margin:0 0 14px;"><strong>Start:</strong> {schedule}</p>
    <a href="{detail_url}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#06b6d4;color:#111827;text-decoration:none;font-weight:700;">
      View Tournament
    </a>
    """
    return send_email(
        to_emails=user.email,
        subject=f"Reminder: {tournament.title} starts in {label}",
        html=_wrap_email("Tournament Starts Soon", body),
    )


def send_entry_fee_paid_email(
    *,
    user,
    tournament,
    amount: int,
    transaction_id: str,
    payment_reference: str,
    fee_amount: int = 0,
    total_amount: int | None = None,
):
    total_amount = total_amount if total_amount is not None else amount + fee_amount
    fee_line = (
        f'<p style="margin:0 0 6px;"><strong>GST/Platform Fee:</strong> ₹{fee_amount}</p>'
        if fee_amount > 0
        else ""
    )
    body = f"""
    <p style="margin:0 0 12px;">Your entry fee payment is confirmed.</p>
    <p style="margin:0 0 6px;"><strong>Tournament:</strong> {tournament.title}</p>
    <p style="margin:0 0 6px;"><strong>Base Amount:</strong> ₹{amount}</p>
    {fee_line}
    <p style="margin:0 0 6px;"><strong>Total Paid:</strong> ₹{total_amount}</p>
    <p style="margin:0 0 6px;"><strong>Transaction ID:</strong> {transaction_id}</p>
    <p style="margin:0;"><strong>Payment Ref:</strong> {payment_reference}</p>
    """
    return send_email(
        to_emails=user.email,
        subject="Entry fee receipt",
        html=_wrap_email("Entry Fee Paid", body),
    )


def send_refund_initiated_email(*, user, tournament, amount: int, transaction_id: str, reason: str):
    body = f"""
    <p style="margin:0 0 12px;">Refund has been initiated for your tournament registration.</p>
    <p style="margin:0 0 6px;"><strong>Tournament:</strong> {tournament.title}</p>
    <p style="margin:0 0 6px;"><strong>Amount:</strong> ₹{amount}</p>
    <p style="margin:0 0 6px;"><strong>Transaction ID:</strong> {transaction_id}</p>
    <p style="margin:0;"><strong>Reason:</strong> {reason}</p>
    """
    return send_email(
        to_emails=user.email,
        subject=f"Refund initiated for {tournament.title}",
        html=_wrap_email("Entry Fee Refund Initiated", body),
    )


def send_payout_initiated_email(*, user, tournament, amount: int, upi_id: str | None, transaction_id: str):
    body = f"""
    <p style="margin:0 0 12px;">₹{amount} is on its way to your UPI account.</p>
    <p style="margin:0 0 6px;"><strong>Tournament:</strong> {tournament.title}</p>
    <p style="margin:0 0 6px;"><strong>Transaction ID:</strong> {transaction_id}</p>
    <p style="margin:0;"><strong>UPI:</strong> {upi_id or "Not provided"}</p>
    """
    return send_email(
        to_emails=user.email,
        subject=f"Prize payout initiated for {tournament.title}",
        html=_wrap_email("Prize Payout Initiated", body),
    )


def send_payout_success_email(*, user, tournament, amount: int, transaction_id: str, transfer_reference: str | None):
    body = f"""
    <p style="margin:0 0 12px;">Your prize payout was completed successfully.</p>
    <p style="margin:0 0 6px;"><strong>Tournament:</strong> {tournament.title}</p>
    <p style="margin:0 0 6px;"><strong>Amount:</strong> ₹{amount}</p>
    <p style="margin:0 0 6px;"><strong>Transaction ID:</strong> {transaction_id}</p>
    <p style="margin:0;"><strong>Transfer Ref:</strong> {transfer_reference or "N/A"}</p>
    """
    return send_email(
        to_emails=user.email,
        subject="Prize payout successful",
        html=_wrap_email("Payout Successful", body),
    )


def send_payout_failed_email(*, user, tournament, amount: int, transaction_id: str, reason: str):
    body = f"""
    <p style="margin:0 0 12px;">Your prize payout could not be completed.</p>
    <p style="margin:0 0 6px;"><strong>Tournament:</strong> {tournament.title}</p>
    <p style="margin:0 0 6px;"><strong>Amount:</strong> ₹{amount}</p>
    <p style="margin:0 0 6px;"><strong>Transaction ID:</strong> {transaction_id}</p>
    <p style="margin:0 0 6px;"><strong>Failure Reason:</strong> {reason}</p>
    <p style="margin:0;color:#fca5a5;">Please retry payout after correcting UPI/bank details.</p>
    """
    return send_email(
        to_emails=user.email,
        subject="Prize payout failed",
        html=_wrap_email("Payout Failed", body),
    )


def send_low_balance_alert_email(*, organizer, required_amount: int, current_balance: int):
    body = f"""
    <p style="margin:0 0 12px;">Your organizer payout balance is low for upcoming tournaments.</p>
    <p style="margin:0 0 6px;"><strong>Required:</strong> ₹{required_amount}</p>
    <p style="margin:0 0 6px;"><strong>Available:</strong> ₹{current_balance}</p>
    <p style="margin:0;">Please add funds to avoid payout delays.</p>
    """
    return send_email(
        to_emails=organizer.email,
        subject="Low payout balance alert",
        html=_wrap_email("Wallet Balance Low", body),
    )


def send_support_ticket_update_email(*, user, ticket, subject: str, summary: str):
    if getattr(user, "role", "") == "admin":
        ticket_url = f"{settings.APP_BASE_URL}/admin/support?ticket={ticket.id}"
    else:
        ticket_url = f"{settings.APP_BASE_URL}/dashboard/help-center?ticket={ticket.id}"
    body = f"""
    <p style="margin:0 0 12px;">Hi <strong>{user.username}</strong>,</p>
    <p style="margin:0 0 12px;">{summary}</p>
    <p style="margin:0 0 6px;"><strong>Ticket:</strong> {ticket.ticket_number}</p>
    <p style="margin:0 0 6px;"><strong>Category:</strong> {ticket.get_category_display()}</p>
    <p style="margin:0 0 16px;"><strong>Status:</strong> {ticket.get_status_display()}</p>
    <a href="{ticket_url}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#f59e0b;color:#111827;text-decoration:none;font-weight:700;">
      Open Ticket
    </a>
    """
    return send_email(
        to_emails=user.email,
        subject=subject,
        html=_wrap_email("Support Ticket Update", body),
    )


def send_payment_invoice_email(*, user, invoice, transaction, pdf_bytes: bytes, filename: str) -> bool:
    tournament_title = transaction.tournament.title if transaction.tournament else "Wallet Recharge"
    fee_line = (
        f'<p style="margin:0 0 6px;"><strong>GST / Platform Fee ({invoice.fee_percent}%):</strong> ₹{invoice.fee_amount}</p>'
        if invoice.fee_amount > 0
        else ""
    )
    body = f"""
    <p style="margin:0 0 12px;">Hi <strong>{user.username}</strong>, your payment was successful.</p>
    <p style="margin:0 0 6px;"><strong>Invoice No:</strong> {invoice.invoice_number}</p>
    <p style="margin:0 0 6px;"><strong>Service:</strong> {tournament_title}</p>
    <p style="margin:0 0 6px;"><strong>Base Amount:</strong> ₹{invoice.base_amount}</p>
    {fee_line}
    <p style="margin:0 0 6px;"><strong>Total Paid:</strong> ₹{invoice.total_amount}</p>
    <p style="margin:0;"><strong>Payment Ref:</strong> {invoice.cf_payment_id or transaction.external_reference or "-"}</p>
    """
    return send_email(
        to_emails=user.email,
        subject=f"Payment Invoice • {invoice.invoice_number}",
        html=_wrap_email("Your Payment Invoice", body),
        attachments=[
            EmailAttachment(
                filename=filename,
                content=pdf_bytes,
                content_type="application/pdf",
            )
        ],
    )
