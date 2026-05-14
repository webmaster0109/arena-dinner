from django.conf import settings
from django.utils import timezone
from django.utils.html import escape

from .emailing import EmailAttachment, send_email

# ── Brand palette ──────────────────────────────────────────────────────────────
_BG          = "#0d1117"          # page background
_CARD        = "#161b27"          # main content card
_CARD_INNER  = "#1c2333"          # inner detail card
_BORDER      = "#2a3349"          # subtle border
_LIME        = "#c8f03a"          # primary accent (lime-green)
_GOLD        = "#f59e0b"          # secondary accent (gold)
_CYAN        = "#22d3ee"          # info accent
_TEXT        = "#e2e8f0"          # body text
_MUTED       = "#8b97b3"          # muted / secondary text
_DANGER      = "#f87171"          # error / danger
_SUCCESS     = "#4ade80"          # success green


def get_website_name() -> str:
    try:
        from dashboards.models import PlatformSetting
        value = PlatformSetting.singleton().website_name
        if value:
            return value
    except Exception:  # noqa: BLE001
        pass
    return "ArenaDinner"


def get_website_logo() -> str:
    try:
        from dashboards.models import PlatformSetting
        value = PlatformSetting.singleton().website_logo
        if value:
            return value
    except Exception:  # noqa: BLE001
        pass
    return ""


# ── Shared layout helpers ──────────────────────────────────────────────────────

def _hero(icon: str, title: str, subtitle: str = "") -> str:
    """Gradient hero banner at the top of every email."""
    sub = f'<p style="margin:10px 0 0;font-size:15px;color:{_MUTED};line-height:1.6;">{subtitle}</p>' if subtitle else ""
    return f"""
    <div style="background:linear-gradient(135deg,#1a2744 0%,#0f1e3d 40%,#1a1035 70%,#2a0f30 100%);
                padding:40px 32px 36px;text-align:center;border-radius:12px 12px 0 0;">
      <div style="font-size:44px;line-height:1;margin-bottom:14px;">{icon}</div>
      <h1 style="margin:0;font-size:26px;font-weight:800;color:#ffffff;
                 letter-spacing:-0.5px;line-height:1.25;">{title}</h1>
      {sub}
    </div>"""


def _detail_row(label: str, value: str, highlight: bool = False) -> str:
    val_color = _LIME if highlight else _TEXT
    return f"""
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid {_BORDER};
                 color:{_MUTED};font-size:13px;width:45%;">{label}</td>
      <td style="padding:10px 0;border-bottom:1px solid {_BORDER};
                 color:{val_color};font-size:13px;font-weight:600;
                 text-align:right;">{value}</td>
    </tr>"""


def _detail_table(rows_html: str) -> str:
    return f"""
    <div style="background:{_CARD_INNER};border:1px solid {_BORDER};
                border-radius:10px;padding:4px 20px 4px;margin:20px 0;">
      <table style="width:100%;border-collapse:collapse;">{rows_html}</table>
    </div>"""


def _cta_button(label: str, url: str, color: str = _LIME) -> str:
    text_color = "#111827" if color in (_LIME, _GOLD, _CYAN) else "#ffffff"
    return f"""
    <div style="text-align:center;margin:28px 0 8px;">
      <a href="{url}"
         style="display:inline-block;padding:13px 32px;border-radius:9px;
                background:{color};color:{text_color};text-decoration:none;
                font-weight:800;font-size:15px;letter-spacing:0.3px;">
        {label} ↗
      </a>
    </div>"""


def _info_banner(icon: str, text: str, color: str = "#1e3a5f", border: str = "#2a5298") -> str:
    return f"""
    <div style="background:{color};border-left:4px solid {border};
                border-radius:8px;padding:14px 18px;margin:20px 0;
                display:flex;align-items:flex-start;gap:12px;">
      <span style="font-size:20px;flex-shrink:0;">{icon}</span>
      <p style="margin:0;color:{_TEXT};font-size:13px;line-height:1.6;">{text}</p>
    </div>"""


def _footer_features() -> str:
    items = [
        ("🛡️", "Secure Platform"),
        ("🏆", "Verified Tournaments"),
        ("⚡", "Instant Payouts"),
    ]
    cols = "".join(
        f'<td style="text-align:center;padding:0 16px;">'
        f'<div style="font-size:22px;margin-bottom:6px;">{icon}</div>'
        f'<div style="color:{_MUTED};font-size:11px;font-weight:600;">{label}</div>'
        f'</td>'
        for icon, label in items
    )
    return f"""
    <table style="width:100%;border-collapse:collapse;margin:24px 0 0;">
      <tr>{cols}</tr>
    </table>"""


def _wrap_email(title: str, body_html: str, *, hero_icon: str = "🎮",
                hero_subtitle: str = "") -> str:
    website_name = get_website_name()
    website_logo = get_website_logo()
    year = timezone.now().strftime("%Y")

    logo_html = (
        f'<img src="{website_logo}" alt="{website_name}" '
        f'style="max-height:40px;max-width:180px;display:block;'
        f'object-fit:contain;margin:0 auto;">'
        if website_logo
        else f'<span style="font-size:20px;font-weight:900;color:{_LIME};'
             f'letter-spacing:-0.5px;">{website_name}</span>'
    )

    support_url = getattr(settings, "APP_BASE_URL", "#") + "/dashboard/help-center"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
</head>
<body style="margin:0;padding:0;background:{_BG};font-family:-apple-system,BlinkMacSystemFont,
             'Segoe UI',Roboto,Arial,sans-serif;">

  <table role="presentation" style="width:100%;border-collapse:collapse;">
    <tr>
      <td style="padding:32px 16px;">

        <!-- Email card -->
        <table role="presentation"
               style="max-width:620px;margin:0 auto;width:100%;
                      background:{_CARD};border:1px solid {_BORDER};
                      border-radius:14px;overflow:hidden;
                      box-shadow:0 8px 40px rgba(0,0,0,.6);">

          <!-- Top logo bar -->
          <tr>
            <td style="padding:18px 28px;background:#111827;
                       border-bottom:1px solid {_BORDER};text-align:center;">
              {logo_html}
            </td>
          </tr>

          <!-- Hero -->
          <tr>
            <td>{_hero(hero_icon, title, hero_subtitle)}</td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:28px 32px 20px;">
              {body_html}
            </td>
          </tr>

          <!-- Divider + features -->
          <tr>
            <td style="padding:0 32px 24px;">
              <div style="border-top:1px solid {_BORDER};"></div>
              {_footer_features()}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#0a0d16;border-top:1px solid {_BORDER};
                       padding:22px 32px;">
              <p style="margin:0 0 6px;font-size:11px;color:{_MUTED};
                         text-align:center;line-height:1.7;">
                You received this email because you are a registered user of
                <strong style="color:{_TEXT};">{website_name}</strong>.<br>
                If you didn't request this, please
                <a href="{support_url}"
                   style="color:{_CYAN};text-decoration:none;">contact support</a>.
              </p>
              <p style="margin:8px 0 0;font-size:11px;color:#4b5563;text-align:center;">
                © {year} {website_name} · All rights reserved
              </p>
            </td>
          </tr>

        </table>
        <!-- End email card -->

      </td>
    </tr>
  </table>

</body>
</html>"""


# ── Individual email senders ────────────────────────────────────────────────────

def send_registration_otp_email(email: str, otp_code: str, expires_minutes: int):
    website_name = get_website_name()
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Use the code below to verify your <strong>{website_name}</strong> account.
      This code is valid for <strong>{expires_minutes} minutes</strong>.
    </p>
    <div style="background:linear-gradient(135deg,#1a2744,#1a1035);
                border:1px solid {_BORDER};border-radius:12px;
                padding:24px;text-align:center;margin:20px 0;">
      <div style="font-size:36px;font-weight:900;letter-spacing:10px;
                  color:{_LIME};font-family:monospace;">{otp_code}</div>
      <p style="margin:10px 0 0;font-size:12px;color:{_MUTED};">One-time password · do not share</p>
    </div>
    <p style="margin:0;font-size:13px;color:{_MUTED};">
      If you did not request this, you can safely ignore this email.
    </p>"""
    return send_email(
        to_emails=email,
        subject=f"Your {website_name} verification code: {otp_code}",
        html=_wrap_email(
            "Verify Your Account",
            body,
            hero_icon="🔐",
            hero_subtitle="Enter the code below to complete your verification.",
        ),
    )


def send_welcome_email(user):
    website_name = get_website_name()
    dashboard_url = f"{settings.APP_BASE_URL}/dashboard"
    tournaments_url = f"{settings.APP_BASE_URL}/tournaments"
    body = f"""
    <p style="margin:0 0 14px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong> 👋<br>
      Welcome to <strong>{website_name}</strong> — the competitive esports platform
      built for serious players. Your account is active and ready.
    </p>
    {_detail_table(
        _detail_row("Username", user.username) +
        _detail_row("Role", user.role.capitalize() if hasattr(user, "role") else "Player") +
        _detail_row("Status", "✅ Verified", highlight=True)
    )}
    {_cta_button("Complete Your Profile", dashboard_url)}
    <div style="text-align:center;margin:12px 0 4px;">
      <a href="{tournaments_url}"
         style="color:{_CYAN};font-size:13px;text-decoration:none;">
        Browse open tournaments →
      </a>
    </div>"""
    return send_email(
        to_emails=user.email,
        subject=f"Welcome to {website_name} 🎮",
        html=_wrap_email(
            f"Welcome to {website_name}!",
            body,
            hero_icon="🎮",
            hero_subtitle="Your account is verified. Let's get you into the action.",
        ),
    )


def send_password_reset_email(user, reset_url: str, expires_minutes: int):
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      We received a request to reset your password. Click the button below
      to create a new one. This link expires in
      <strong>{expires_minutes} minutes</strong>.
    </p>
    {_cta_button("Reset My Password", reset_url, _LIME)}
    {_info_banner("⚠️",
        "If you did not request a password reset, please ignore this email. "
        "Your account remains secure.",
        "#2a1a0f", "#f59e0b")}
    <p style="margin:12px 0 0;font-size:12px;color:{_MUTED};">
      Or copy this link: <span style="color:{_CYAN};word-break:break-all;">{reset_url}</span>
    </p>"""
    return send_email(
        to_emails=user.email,
        subject="Reset your password",
        html=_wrap_email(
            "Password Reset Request",
            body,
            hero_icon="🔑",
            hero_subtitle="Follow the link below to set a new password.",
        ),
    )


def send_new_device_alert_email(user, *, ip_address: str, location: str, user_agent: str):
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      A new device just signed in to your account.
    </p>
    {_detail_table(
        _detail_row("IP Address", ip_address or "Unknown") +
        _detail_row("Location", location or "Unknown") +
        _detail_row("Device", user_agent[:60] + "…" if len(user_agent or "") > 60 else (user_agent or "Unknown"))
    )}
    {_info_banner("🚨",
        "If this wasn't you, reset your password immediately to secure your account.",
        "#2a0f0f", "#f87171")}"""
    return send_email(
        to_emails=user.email,
        subject="Security alert: new login detected",
        html=_wrap_email(
            "New Device Login Detected",
            body,
            hero_icon="🛡️",
            hero_subtitle="We noticed a sign-in from a new device.",
        ),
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
    fee_label = "Free" if entry_fee <= 0 else f"₹{entry_fee}"
    rows = (
        _detail_row("Team", team_name) +
        _detail_row("Tournament", tournament.title) +
        _detail_row("Schedule", schedule_label) +
        _detail_row("Entry Fee", fee_label) +
        _detail_row("Registration ID", f"#{registration_id[:8].upper()}", highlight=True)
    )
    if transaction_id:
        rows += _detail_row("Transaction ID", transaction_id[:16] + "…")
    if payment_reference:
        rows += _detail_row("Payment Ref", payment_reference)

    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Your team <strong style="color:{_LIME};">{team_name}</strong> has been
      successfully registered for
      <strong style="color:#fff;">{tournament.title}</strong>.
    </p>
    {_detail_table(rows)}
    {_cta_button("View Bracket", bracket_url)}
    {_info_banner("📋",
        "Keep this confirmation for your records. "
        "You will receive a reminder before the tournament begins.",
        "#0f2a1a", "#22c55e")}"""
    return send_email(
        to_emails=user.email,
        subject=f"Registration confirmed · {tournament.title}",
        html=_wrap_email(
            "Registration Confirmed!",
            body,
            hero_icon="🏆",
            hero_subtitle=f"You're in — {tournament.title} awaits.",
        ),
    )


def send_tournament_start_reminder_email(*, user, tournament, hours_left: int):
    label = "24 hours" if hours_left == 24 else "1 hour"
    detail_url = f"{settings.APP_BASE_URL}/tournaments/{tournament.id}"
    schedule = tournament.start_date.strftime("%d %b %Y, %I:%M %p") if tournament.start_date else "TBD"
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Your tournament kicks off in <strong style="color:{_LIME};">{label}</strong>.
      Make sure your squad is ready.
    </p>
    {_detail_table(
        _detail_row("Tournament", tournament.title) +
        _detail_row("Starts", schedule, highlight=True)
    )}
    {_cta_button("View Tournament", detail_url)}"""
    return send_email(
        to_emails=user.email,
        subject=f"⏰ Reminder: {tournament.title} starts in {label}",
        html=_wrap_email(
            f"Tournament Starts in {label}",
            body,
            hero_icon="⏰",
            hero_subtitle="Time to warm up. Your match is almost here.",
        ),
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
    rows = (
        _detail_row("Tournament", tournament.title) +
        _detail_row("Base Amount", f"₹{amount}")
    )
    if fee_amount > 0:
        rows += _detail_row("GST / Platform Fee", f"₹{fee_amount}")
    rows += (
        _detail_row("Total Paid", f"₹{total_amount}", highlight=True) +
        _detail_row("Transaction ID", transaction_id) +
        _detail_row("Payment Ref", payment_reference)
    )
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Your entry fee payment has been confirmed.
    </p>
    {_detail_table(rows)}
    {_info_banner("🧾",
        "This is your payment receipt. Please save it for future reference.",
        "#0f2a1a", _SUCCESS)}"""
    return send_email(
        to_emails=user.email,
        subject="Entry fee receipt confirmed",
        html=_wrap_email(
            "Payment Confirmed",
            body,
            hero_icon="💳",
            hero_subtitle="Your entry fee has been received and processed.",
        ),
    )


def send_refund_initiated_email(*, user, tournament, amount: int, transaction_id: str, reason: str):
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      A refund has been initiated for your tournament registration.
    </p>
    {_detail_table(
        _detail_row("Tournament", tournament.title) +
        _detail_row("Refund Amount", f"₹{amount}", highlight=True) +
        _detail_row("Transaction ID", transaction_id) +
        _detail_row("Reason", reason)
    )}
    {_info_banner("💸",
        "Refunds typically reflect within 3–5 business days depending on your bank.",
        "#1a2744", _CYAN)}"""
    return send_email(
        to_emails=user.email,
        subject=f"Refund initiated · {tournament.title}",
        html=_wrap_email(
            "Refund Initiated",
            body,
            hero_icon="↩️",
            hero_subtitle="Your refund is being processed.",
        ),
    )


def send_payout_initiated_email(*, user, tournament, amount: int, upi_id: str | None, transaction_id: str):
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Your prize payout of <strong style="color:{_LIME};">₹{amount}</strong> is on its way!
    </p>
    {_detail_table(
        _detail_row("Tournament", tournament.title) +
        _detail_row("Payout Amount", f"₹{amount}", highlight=True) +
        _detail_row("UPI / Destination", upi_id or "On file") +
        _detail_row("Transaction ID", transaction_id)
    )}
    {_info_banner("🚀",
        "Payouts usually arrive within 24 hours. Check your bank or UPI app.",
        "#0f2a1a", _SUCCESS)}"""
    return send_email(
        to_emails=user.email,
        subject=f"Prize payout initiated · {tournament.title}",
        html=_wrap_email(
            "Prize Payout Initiated",
            body,
            hero_icon="🏅",
            hero_subtitle="Your winnings are on the way.",
        ),
    )


def send_payout_success_email(*, user, tournament, amount: int, transaction_id: str, transfer_reference: str | None):
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Your prize payout was completed successfully. The funds have been transferred.
    </p>
    {_detail_table(
        _detail_row("Tournament", tournament.title) +
        _detail_row("Amount Paid", f"₹{amount}", highlight=True) +
        _detail_row("Transaction ID", transaction_id) +
        _detail_row("Transfer Ref", transfer_reference or "N/A")
    )}
    {_info_banner("✅",
        "Funds may take 1–3 hours to appear in your account.",
        "#0f2a1a", _SUCCESS)}"""
    return send_email(
        to_emails=user.email,
        subject="Prize payout successful 🎉",
        html=_wrap_email(
            "Payout Successful!",
            body,
            hero_icon="🎉",
            hero_subtitle="Your winnings have landed.",
        ),
    )


def send_payout_failed_email(*, user, tournament, amount: int, transaction_id: str, reason: str):
    support_url = getattr(settings, "APP_BASE_URL", "#") + "/dashboard/help-center"
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Unfortunately, your prize payout could not be completed.
    </p>
    {_detail_table(
        _detail_row("Tournament", tournament.title) +
        _detail_row("Amount", f"₹{amount}") +
        _detail_row("Transaction ID", transaction_id) +
        _detail_row("Failure Reason", reason)
    )}
    {_info_banner("🚨",
        "Please verify your UPI ID or bank details and retry from your wallet page. "
        "Contact support if the issue persists.",
        "#2a0f0f", _DANGER)}
    {_cta_button("Contact Support", support_url, _GOLD)}"""
    return send_email(
        to_emails=user.email,
        subject="Prize payout failed",
        html=_wrap_email(
            "Payout Failed",
            body,
            hero_icon="❌",
            hero_subtitle="We were unable to complete your payout.",
        ),
    )


def send_tournament_winner_email(
    *,
    user,
    tournament,
    position: int,
    prize_amount: int,
    team_name: str | None = None,
    match_number: int | None = None,
    map_name: str | None = None,
    total_points: int | None = None,
    kills: int | None = None,
    placement_points: int | None = None,
    kill_points: int | None = None,
):
    leaderboard_url = f"{settings.APP_BASE_URL}/tournaments/{tournament.id}"
    position_suffix = {1: "st", 2: "nd", 3: "rd"}.get(position, "th")
    rank_label = f"{position}{position_suffix}"
    title = f"You finished {rank_label} in {tournament.title}"
    rows = (
        _detail_row("Tournament", tournament.title) +
        _detail_row("Final Position", f"#{position}", highlight=True) +
        _detail_row("Prize Credited", f"₹{prize_amount}", highlight=True)
    )
    if team_name:
        rows += _detail_row("Team", team_name)
    if match_number is not None:
        rows += _detail_row("Match", f"#{match_number}")
    if map_name:
        rows += _detail_row("Map", map_name)
    if total_points is not None:
        rows += _detail_row("Total Points", str(total_points))
    if kills is not None:
        rows += _detail_row("Kills", str(kills))
    if placement_points is not None:
        rows += _detail_row("Placement Points", str(placement_points))
    if kill_points is not None:
        rows += _detail_row("Kill Points", str(kill_points))

    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Congratulations! Tournament results are now confirmed and your winner payout has been credited.
    </p>
    {_detail_table(rows)}
    {_info_banner("🏆",
        "Keep this email for your record. You can also verify standings and payout details from the tournament page.",
        "#0f2a1a", _SUCCESS)}
    {_cta_button("View Tournament Results", leaderboard_url)}"""

    return send_email(
        to_emails=user.email,
        subject=f"🏆 Winner payout confirmed - {tournament.title}",
        html=_wrap_email(
            title,
            body,
            hero_icon="🏆",
            hero_subtitle="Final results are locked and your reward is credited.",
        ),
    )


def send_tournament_room_code_email(
    *,
    user,
    tournament,
    game_label: str,
    match_number: int,
    room_code: str,
    room_password: str | None = None,
    match_start_time: str | None = None,
    instructions: str | None = None,
    custom_message: str | None = None,
) -> bool:
    tournament_url = f"{settings.APP_BASE_URL}/tournaments/{tournament.id}"
    rows = (
        _detail_row("Tournament", tournament.title, highlight=True)
        + _detail_row("Game", game_label)
        + _detail_row("Match", f"Match {int(match_number)}")
        + _detail_row("Room Code", escape(room_code), highlight=True)
    )
    if room_password:
        rows += _detail_row("Room Password", escape(room_password), highlight=True)
    if match_start_time:
        rows += _detail_row("Start Time", escape(match_start_time))

    message_html = ""
    if custom_message:
        message_html += f"""
        <div style="background:{_CARD_INNER};border:1px solid {_BORDER};border-radius:10px;padding:14px 16px;margin:16px 0 10px;">
          <p style="margin:0;color:{_MUTED};font-size:12px;letter-spacing:.08em;text-transform:uppercase;">Organizer Message</p>
          <p style="margin:8px 0 0;color:{_TEXT};font-size:13px;line-height:1.7;white-space:pre-wrap;">{escape(custom_message)}</p>
        </div>"""

    if instructions:
        message_html += f"""
        <div style="background:{_CARD_INNER};border:1px solid {_BORDER};border-radius:10px;padding:14px 16px;margin:0 0 10px;">
          <p style="margin:0;color:{_MUTED};font-size:12px;letter-spacing:.08em;text-transform:uppercase;">Instructions</p>
          <p style="margin:8px 0 0;color:{_TEXT};font-size:13px;line-height:1.7;white-space:pre-wrap;">{escape(instructions)}</p>
        </div>"""

    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Your organizer has shared the private room details for your upcoming tournament match.
    </p>
    {_detail_table(rows)}
    {message_html}
    {_info_banner("⚠️",
        "Do not share this room code with unregistered users. Unauthorized sharing may lead to disqualification.",
        "#2a1a0f", _GOLD)}
    {_cta_button("Open Tournament", tournament_url)}
    """
    return send_email(
        to_emails=user.email,
        subject=f"🎮 Room Code - {tournament.title} (Match {int(match_number)})",
        html=_wrap_email(
            "Tournament Room Code",
            body,
            hero_icon="🎮",
            hero_subtitle="Use these details to join your match lobby on time.",
        ),
    )


def send_low_balance_alert_email(*, organizer, required_amount: int, current_balance: int):
    wallet_url = getattr(settings, "APP_BASE_URL", "#") + "/org/settings"
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{organizer.username}</strong>,<br>
      Your organizer payout balance is running low. Please top up to avoid
      delays in prize payouts for your upcoming tournaments.
    </p>
    {_detail_table(
        _detail_row("Required Balance", f"₹{required_amount}") +
        _detail_row("Current Balance", f"₹{current_balance}", highlight=True)
    )}
    {_cta_button("Add Funds", wallet_url, _GOLD)}"""
    return send_email(
        to_emails=organizer.email,
        subject="⚠️ Low payout balance alert",
        html=_wrap_email(
            "Wallet Balance Low",
            body,
            hero_icon="⚠️",
            hero_subtitle="Top up now to keep payouts running smoothly.",
        ),
    )


def send_support_ticket_update_email(*, user, ticket, subject: str, summary: str):
    if getattr(user, "role", "") == "admin":
        ticket_url = f"{settings.APP_BASE_URL}/admin/support?ticket={ticket.id}"
    else:
        ticket_url = f"{settings.APP_BASE_URL}/dashboard/help-center?ticket={ticket.id}"
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      {summary}
    </p>
    {_detail_table(
        _detail_row("Ticket No.", ticket.ticket_number, highlight=True) +
        _detail_row("Category", ticket.get_category_display()) +
        _detail_row("Status", ticket.get_status_display())
    )}
    {_cta_button("Open Ticket", ticket_url)}"""
    return send_email(
        to_emails=user.email,
        subject=subject,
        html=_wrap_email(
            "Support Ticket Update",
            body,
            hero_icon="🎧",
            hero_subtitle="There's an update on your support request.",
        ),
    )


def send_payment_invoice_email(*, user, invoice, transaction, pdf_bytes: bytes, filename: str) -> bool:
    tournament_title = transaction.tournament.title if transaction.tournament else "Wallet Recharge"
    rows = (
        _detail_row("Invoice No.", invoice.invoice_number, highlight=True) +
        _detail_row("Service", tournament_title) +
        _detail_row("Base Amount", f"₹{invoice.base_amount}")
    )
    if invoice.fee_amount > 0:
        rows += _detail_row(f"GST / Platform Fee ({invoice.fee_percent}%)", f"₹{invoice.fee_amount}")
    rows += (
        _detail_row("Total Paid", f"₹{invoice.total_amount}", highlight=True) +
        _detail_row("Payment Ref", invoice.cf_payment_id or transaction.external_reference or "—")
    )
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      Hi <strong style="color:#fff;">{user.username}</strong>,<br>
      Your payment was successful. Your invoice is attached to this email as a PDF.
    </p>
    {_detail_table(rows)}
    {_info_banner("🧾",
        "Your invoice PDF is attached. Please retain it for your records.",
        "#0f2a1a", _SUCCESS)}"""
    return send_email(
        to_emails=user.email,
        subject=f"Invoice #{invoice.invoice_number}",
        html=_wrap_email(
            "Your Payment Invoice",
            body,
            hero_icon="🧾",
            hero_subtitle="Your payment has been processed successfully.",
        ),
        attachments=[
            EmailAttachment(
                filename=filename,
                content=pdf_bytes,
                content_type="application/pdf",
            )
        ],
    )


def send_contact_us_submission_email(
    *,
    to_emails,
    submission,
    website_name: str,
) -> bool:
    subject = f"[{website_name}] Contact Us: {submission.subject}"
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.6;">
      A new contact request was submitted from the public website.
    </p>
    {_detail_table(
        _detail_row("Name", escape(submission.name)) +
        _detail_row("Email", escape(submission.email), highlight=True) +
        _detail_row("Phone", escape(submission.phone_number or "Not provided")) +
        _detail_row("Subject", escape(submission.subject)) +
        _detail_row("Source IP", escape(submission.source_ip or "Unknown"))
    )}
    <div style="background:{_CARD_INNER};border:1px solid {_BORDER};border-radius:10px;padding:16px;margin:14px 0 6px;">
      <p style="margin:0 0 8px;color:{_MUTED};font-size:12px;letter-spacing:.08em;text-transform:uppercase;">Message</p>
      <p style="margin:0;color:{_TEXT};font-size:14px;line-height:1.7;white-space:pre-wrap;">{escape(submission.message)}</p>
    </div>"""
    return send_email(
        to_emails=to_emails,
        subject=subject,
        html=_wrap_email(
            "New Contact Submission",
            body,
            hero_icon="📬",
            hero_subtitle="A visitor submitted a new Contact Us request.",
        ),
    )


def send_contact_us_ack_email(*, submission, website_name: str) -> bool:
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.7;">
      Hi <strong style="color:#fff;">{escape(submission.name)}</strong>,<br>
      Thanks for contacting <strong>{escape(website_name)}</strong>. Your request has been received and shared with our support team.
    </p>
    {_detail_table(
        _detail_row("Subject", escape(submission.subject), highlight=True) +
        _detail_row("Submitted At", timezone.localtime(submission.created_at).strftime("%d %b %Y, %I:%M %p")) +
        _detail_row("Reference", str(submission.id)[:8].upper())
    )}
    <p style="margin:0;color:{_MUTED};font-size:13px;line-height:1.7;">
      We will get back to you at <strong style="color:{_TEXT};">{escape(submission.email)}</strong> as soon as possible.
    </p>"""
    return send_email(
        to_emails=submission.email,
        subject=f"We received your message - {website_name}",
        html=_wrap_email(
            "Contact Request Received",
            body,
            hero_icon="✅",
            hero_subtitle="Your message is in our queue and will be reviewed shortly.",
        ),
    )


def render_promotional_email_html(*, subject: str, body_text: str) -> str:
    normalized_subject = escape((subject or "").strip() or "Platform Update")
    normalized_body = escape((body_text or "").strip()).replace("\n", "<br>")
    body = f"""
    <p style="margin:0 0 16px;color:{_TEXT};font-size:15px;line-height:1.7;">
      {normalized_body}
    </p>
    <p style="margin:14px 0 0;color:{_MUTED};font-size:13px;line-height:1.7;">
      You are receiving this promotional update because you are a registered user of {escape(get_website_name())}.
    </p>"""
    return _wrap_email(
        normalized_subject,
        body,
        hero_icon="📣",
        hero_subtitle="Latest update from the platform team.",
    )


def send_promotional_email(*, to_email: str, subject: str, body_text: str) -> bool:
    return send_email(
        to_emails=to_email,
        subject=subject,
        html=render_promotional_email_html(subject=subject, body_text=body_text),
    )
