import json
import logging
from typing import Iterable
from urllib import error, request
import base64
from dataclasses import dataclass
from django.core.mail import EmailMultiAlternatives
from django.conf import settings

logger = logging.getLogger(__name__)


@dataclass(slots=True)
class EmailAttachment:
    filename: str
    content: bytes
    content_type: str = "application/octet-stream"


def _normalize_recipients(to_emails: str | Iterable[str]) -> list[str]:
    if isinstance(to_emails, str):
        value = to_emails.strip()
        return [value] if value else []
    return [email.strip() for email in to_emails if email and email.strip()]


def send_email(
    *,
    to_emails: str | Iterable[str],
    subject: str,
    html: str,
    text: str | None = None,
    attachments: Iterable[EmailAttachment] | None = None,
) -> bool:
    recipients = _normalize_recipients(to_emails)
    if not recipients:
        return False

    payload: dict[str, object] = {
        "from": settings.DEFAULT_FROM_EMAIL,
        "to": recipients,
        "subject": subject,
        "html": html,
    }
    if text:
        payload["text"] = text

    prepared_attachments = list(attachments or [])
    if prepared_attachments:
        payload["attachments"] = [
            {
                "filename": attachment.filename,
                "content": base64.b64encode(attachment.content).decode("utf-8"),
                "type": attachment.content_type,
            }
            for attachment in prepared_attachments
        ]

    resend_api_key = getattr(settings, "RESEND_API_KEY", "").strip()
    resend_api_url = getattr(settings, "RESEND_API_URL", "https://api.resend.com/emails").strip()

    if resend_api_key:
        req = request.Request(
            resend_api_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {resend_api_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with request.urlopen(req, timeout=20) as response:
                if 200 <= int(response.status) < 300:
                    return True
                logger.error("Resend returned non-success status %s for %s", response.status, subject)
                return False
        except error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            logger.error("Failed to send email via Resend (%s): %s", exc.code, body)
            return False
        except Exception as exc:  # noqa: BLE001
            logger.exception("Unexpected Resend send failure: %s", exc)
            return False

    if not settings.EMAIL_HOST_PASSWORD or not settings.EMAIL_HOST_USER:
        logger.warning("No email transport configured. Skipping email send: %s", subject)
        return False

    try:
        message = EmailMultiAlternatives(
            subject=payload["subject"],
            body=payload.get("text", ""),
            from_email=payload["from"],
            to=payload["to"],
        )
        message.attach_alternative(payload.get("html", ""), "text/html")
        for attachment in prepared_attachments:
            message.attach(attachment.filename, attachment.content, attachment.content_type)
        message.send(fail_silently=False)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.exception("Unexpected SMTP send failure: %s", exc)
        return False
