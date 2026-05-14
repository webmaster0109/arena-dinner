import hashlib
import ipaddress
import secrets
from datetime import timedelta
from urllib import error, parse, request as urllib_request

from django.conf import settings
from django.utils import timezone


def hash_secret(value: str) -> str:
    payload = f"{value}:{settings.SECRET_KEY}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def generate_numeric_otp(length: int = 6) -> str:
    return "".join(secrets.choice("0123456789") for _ in range(length))


def generate_secure_token(length: int = 32) -> str:
    return secrets.token_urlsafe(length)


def otp_expiry_time():
    return timezone.now() + timedelta(minutes=settings.REGISTRATION_OTP_EXPIRY_MINUTES)


def password_reset_expiry_time():
    return timezone.now() + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_EXPIRY_MINUTES)


def _is_trusted_proxy(remote_addr: str) -> bool:
    trusted_proxies = getattr(settings, "TRUSTED_PROXY_IPS", [])
    if not remote_addr or not trusted_proxies:
        return False

    try:
        remote_ip = ipaddress.ip_address(remote_addr)
    except ValueError:
        return False

    for trusted_proxy in trusted_proxies:
        try:
            trusted_network = ipaddress.ip_network(str(trusted_proxy), strict=False)
        except ValueError:
            continue
        if remote_ip in trusted_network:
            return True
    return False


def get_client_ip(request) -> str:
    remote_addr = request.META.get("REMOTE_ADDR", "").strip()
    if _is_trusted_proxy(remote_addr):
        forwarded_for = request.META.get("HTTP_X_FORWARDED_FOR")
        if forwarded_for:
            return forwarded_for.split(",")[0].strip()
        real_ip = request.META.get("HTTP_X_REAL_IP")
        if real_ip:
            return real_ip.strip()
    return remote_addr


def resolve_ip_location(ip_address: str) -> str:
    if not ip_address or ip_address in {"127.0.0.1", "::1"}:
        return "Local development"
    try:
        url = f"https://ipapi.co/{parse.quote(ip_address)}/json/"
        with urllib_request.urlopen(url, timeout=2) as response:
            payload = response.read().decode("utf-8", errors="replace")
    except (error.URLError, TimeoutError, ValueError):
        return "Unknown location"
    except Exception:  # noqa: BLE001
        return "Unknown location"

    try:
        import json

        data = json.loads(payload)
    except Exception:  # noqa: BLE001
        return "Unknown location"

    city = str(data.get("city") or "").strip()
    region = str(data.get("region") or "").strip()
    country = str(data.get("country_name") or "").strip()
    parts = [part for part in [city, region, country] if part]
    if not parts:
        return "Unknown location"
    return ", ".join(parts)
