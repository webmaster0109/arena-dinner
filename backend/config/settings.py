from datetime import timedelta
from pathlib import Path
import os

from corsheaders.defaults import default_headers
from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.lower() in {"1", "true", "yes", "on"}


def env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


def required_env(name: str, *, context: str) -> str:
    value = (os.getenv(name) or "").strip()
    if not value:
        raise ImproperlyConfigured(f"{name} must be set for {context}.")
    return value


DEBUG = env_bool("DJANGO_DEBUG", False)

DJANGO_SECRET_KEY_PLACEHOLDERS = {
    "change-me-in-production-change-me-in-production",
    "replace-with-long-secure-secret-at-least-32-bytes",
}
DJANGO_JWT_SIGNING_KEY_PLACEHOLDERS = {
    *DJANGO_SECRET_KEY_PLACEHOLDERS,
    "replace-with-long-jwt-signing-key-at-least-32-bytes",
}


def require_configured_secret(
    name: str,
    value: str | None,
    *,
    placeholders: set[str],
    min_bytes: int = 32,
) -> str:
    configured = (value or "").strip()
    if not configured:
        raise ImproperlyConfigured(f"{name} must be set.")
    if configured in placeholders:
        raise ImproperlyConfigured(f"{name} must not use a placeholder value.")
    if len(configured.encode("utf-8")) < min_bytes:
        raise ImproperlyConfigured(f"{name} must be at least {min_bytes} bytes.")
    return configured


def require_distinct_secret(
    name: str,
    value: str,
    other_name: str,
    other_value: str,
) -> None:
    if value == other_value:
        raise ImproperlyConfigured(f"{name} must be different from {other_name}.")


SECRET_KEY = require_configured_secret(
    "DJANGO_SECRET_KEY",
    os.getenv("DJANGO_SECRET_KEY"),
    placeholders=DJANGO_SECRET_KEY_PLACEHOLDERS,
)
JWT_SIGNING_KEY = require_configured_secret(
    "DJANGO_JWT_SIGNING_KEY",
    os.getenv("DJANGO_JWT_SIGNING_KEY"),
    placeholders=DJANGO_JWT_SIGNING_KEY_PLACEHOLDERS,
)
require_distinct_secret(
    "DJANGO_JWT_SIGNING_KEY",
    JWT_SIGNING_KEY,
    "DJANGO_SECRET_KEY",
    SECRET_KEY,
)

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")
if not DEBUG and "*" in ALLOWED_HOSTS:
    raise ImproperlyConfigured("DJANGO_ALLOWED_HOSTS cannot include '*' when DJANGO_DEBUG is false.")

TRUSTED_PROXY_IPS = env_list("DJANGO_TRUSTED_PROXY_IPS")
TRUST_PROXY_HEADERS = env_bool("DJANGO_TRUST_PROXY_HEADERS", bool(TRUSTED_PROXY_IPS))
if TRUST_PROXY_HEADERS and not TRUSTED_PROXY_IPS and not DEBUG:
    raise ImproperlyConfigured(
        "DJANGO_TRUSTED_PROXY_IPS must be set before trusting forwarded proxy headers in production."
    )

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    "corsheaders",
    "rest_framework",
    "rest_framework_simplejwt",
    "django_extensions",
    "accounts",
    "tournaments",
    "referrals",
    "achievements.apps.AchievementsConfig",
    "push_notifications.apps.PushNotificationsConfig",
    "dashboards",
    "news.apps.NewsConfig",
    "uploads.apps.UploadsConfig",
    "support.apps.SupportConfig",
    "anymail",
    "kyc.apps.KycConfig",
]

try:
    import channels  # noqa: F401
except Exception:  # noqa: BLE001
    channels = None
else:
    INSTALLED_APPS.append("channels")

MIDDLEWARE = [
    "config.middleware.ServerPushMiddleware",
    "config.middleware.RequestObservabilityMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DB_ENGINE = (os.getenv("DB_ENGINE", "postgres") or "").strip().lower()
if DB_ENGINE not in {"postgres", "postgresql"}:
    raise ImproperlyConfigured(
        "Only PostgreSQL is supported. Set DB_ENGINE=postgres and configure DB_NAME, DB_USER, and DB_HOST."
    )

# if DEBUG:
#     DATABASES = {
#         "default": {
#             "ENGINE": "django.db.backends.sqlite3",
#             "NAME": BASE_DIR / "db.sqlite3",
#         }
#     }
# else:
    # DB_NAME = required_env("DB_NAME", context="PostgreSQL")
    # DB_USER = required_env("DB_USER", context="PostgreSQL")
    # DB_HOST = required_env("DB_HOST", context="PostgreSQL")
    # DB_PORT = (os.getenv("DB_PORT") or "5432").strip() or "5432"
    # DB_SSL_MODE = (os.getenv("SSL_MODE") or "require").strip() or "require"

DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.getenv("DB_NAME"),
            "USER": os.getenv("DB_USER"),
            "PASSWORD": os.getenv("DB_PASSWORD"),
            "HOST": os.getenv("DB_HOST"),
            "PORT": os.getenv("DB_PORT"),
            # "OPTIONS": {
            #     "sslmode": DB_SSL_MODE,
            # },
        }
    }

# Replica is optional — only activated when DB_REPLICA_HOST is set.
# if os.getenv("DB_REPLICA_HOST"):
#     DATABASES["replica"] = {
#         "ENGINE": "django.db.backends.postgresql",
#         "NAME": os.getenv("DB_REPLICA_NAME", DB_NAME),
#         "USER": os.getenv("DB_REPLICA_USER", DB_USER),
#         "PASSWORD": os.getenv("DB_REPLICA_PASSWORD", os.getenv("DB_PASSWORD")),
#         "HOST": os.getenv("DB_REPLICA_HOST"),
#         "PORT": os.getenv("DB_REPLICA_PORT", "5432"),
#         "OPTIONS": {
#             "sslmode": DB_SSL_MODE,
#         },
#         "TEST": {
#             # Point replica at default DB during test runs — no second DB needed.
#             "MIRROR": "default",
#         },
#     }
#     DATABASE_ROUTERS = ["config.db_router.ReplicaRouter"]

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = os.getenv("DJANGO_TIME_ZONE", "Asia/Kolkata")
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("DJANGO_CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if origin.strip()
]
CORS_ALLOW_HEADERS = [*default_headers, "x-device-id"]
CORS_ALLOW_CREDENTIALS = env_bool("DJANGO_CORS_ALLOW_CREDENTIALS", True)

CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("DJANGO_CSRF_TRUSTED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if origin.strip()
]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "accounts.authentication.CookieJWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticatedOrReadOnly",
    ),
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "AUTH_HEADER_TYPES": ("Bearer",),
    "SIGNING_KEY": JWT_SIGNING_KEY,
}

JWT_ACCESS_COOKIE_NAME = os.getenv("JWT_ACCESS_COOKIE_NAME", "arena_access_token").strip() or "arena_access_token"
JWT_REFRESH_COOKIE_NAME = os.getenv("JWT_REFRESH_COOKIE_NAME", "arena_refresh_token").strip() or "arena_refresh_token"
JWT_COOKIE_SECURE = env_bool("JWT_COOKIE_SECURE", not DEBUG)
JWT_COOKIE_SAMESITE = os.getenv("JWT_COOKIE_SAMESITE", "Lax").strip() or "Lax"
if JWT_COOKIE_SAMESITE not in {"Lax", "Strict", "None"}:
    raise ImproperlyConfigured("JWT_COOKIE_SAMESITE must be one of Lax, Strict, or None.")
if JWT_COOKIE_SAMESITE == "None" and not JWT_COOKIE_SECURE and not DEBUG:
    raise ImproperlyConfigured("JWT_COOKIE_SECURE must be true when JWT_COOKIE_SAMESITE=None in production.")
JWT_COOKIE_DOMAIN = os.getenv("JWT_COOKIE_DOMAIN", "").strip()
JWT_ACCESS_COOKIE_PATH = os.getenv("JWT_ACCESS_COOKIE_PATH", "/").strip() or "/"
JWT_REFRESH_COOKIE_PATH = os.getenv("JWT_REFRESH_COOKIE_PATH", "/api/auth/").strip() or "/api/auth/"

APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:5173").rstrip("/")
BACKEND_BASE_URL = os.getenv("BACKEND_BASE_URL", "http://localhost:8000").rstrip("/")
WEBSOCKET_ALLOWED_ORIGINS = env_list("DJANGO_WEBSOCKET_ALLOWED_ORIGINS")
if not WEBSOCKET_ALLOWED_ORIGINS:
    WEBSOCKET_ALLOWED_ORIGINS = sorted(
        {
            origin.rstrip("/")
            for origin in [APP_BASE_URL, *CORS_ALLOWED_ORIGINS, *CSRF_TRUSTED_ORIGINS]
            if origin
        }
    )

# EMAIL_BACKEND = "anymail.backends.resend.EmailBackend"
# ANYMAIL = {
#     "RESEND_API_KEY": os.getenv("RESEND_API_KEY", "").strip(),
# }
# DEFAULT_FROM_EMAIL=os.getenv("DEFAULT_FROM_EMAIL", "onboarding@resend.dev").strip()

REGISTRATION_OTP_EXPIRY_MINUTES = int(os.getenv("REGISTRATION_OTP_EXPIRY_MINUTES", "10"))
PASSWORD_RESET_TOKEN_EXPIRY_MINUTES = int(os.getenv("PASSWORD_RESET_TOKEN_EXPIRY_MINUTES", "30"))
TOURNAMENT_REMINDER_LEAD_HOURS = [24, 1]
MATCH_DEFAULT_DURATION_MINUTES = env_int("MATCH_DEFAULT_DURATION_MINUTES", 50)
REFERRAL_MAX_PER_IP_24H = env_int("REFERRAL_MAX_PER_IP_24H", 12)
REFERRAL_MAX_PER_DEVICE_24H = env_int("REFERRAL_MAX_PER_DEVICE_24H", 5)

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https") if TRUST_PROXY_HEADERS else None
USE_X_FORWARDED_HOST = env_bool("DJANGO_USE_X_FORWARDED_HOST", False) if TRUST_PROXY_HEADERS else False
SECURE_SSL_REDIRECT = env_bool("DJANGO_SECURE_SSL_REDIRECT", not DEBUG)
SECURE_HSTS_SECONDS = env_int("DJANGO_SECURE_HSTS_SECONDS", 31536000 if not DEBUG else 0)
SECURE_HSTS_INCLUDE_SUBDOMAINS = env_bool("DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS", not DEBUG)
SECURE_HSTS_PRELOAD = env_bool("DJANGO_SECURE_HSTS_PRELOAD", False)
SECURE_CONTENT_TYPE_NOSNIFF = True
REFERRER_POLICY = "strict-origin-when-cross-origin"
SESSION_COOKIE_SECURE = env_bool("DJANGO_SESSION_COOKIE_SECURE", not DEBUG)
CSRF_COOKIE_SECURE = env_bool("DJANGO_CSRF_COOKIE_SECURE", not DEBUG)

EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
EMAIL_HOST = os.getenv("EMAIL_HOST", "smtp.gmail.com")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", "jenniesep220@gmail.com").strip()
CONTACT_US_RECIPIENTS = os.getenv("CONTACT_US_RECIPIENTS", "").strip()
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
RESEND_API_URL = os.getenv("RESEND_API_URL", "https://api.resend.com/emails").strip()

WEB_PUSH_VAPID_PUBLIC_KEY = os.getenv("WEB_PUSH_VAPID_PUBLIC_KEY", "").strip()
WEB_PUSH_VAPID_PRIVATE_KEY = os.getenv("WEB_PUSH_VAPID_PRIVATE_KEY", "").strip()
WEB_PUSH_VAPID_SUBJECT = (
    os.getenv("WEB_PUSH_VAPID_SUBJECT", f"mailto:{DEFAULT_FROM_EMAIL}").strip()
    or f"mailto:{DEFAULT_FROM_EMAIL}"
)
WEB_PUSH_ENABLED = env_bool(
    "WEB_PUSH_ENABLED",
    bool(WEB_PUSH_VAPID_PUBLIC_KEY and WEB_PUSH_VAPID_PRIVATE_KEY),
)
WEB_PUSH_TTL_SECONDS = env_int("WEB_PUSH_TTL_SECONDS", 3600)
WEB_PUSH_DEFAULT_ICON = os.getenv("WEB_PUSH_DEFAULT_ICON", "/vite.svg").strip() or "/vite.svg"
WEB_PUSH_DEFAULT_BADGE = os.getenv("WEB_PUSH_DEFAULT_BADGE", WEB_PUSH_DEFAULT_ICON).strip() or WEB_PUSH_DEFAULT_ICON

CASHFREE_APP_ID = os.getenv("CASHFREE_APP_ID", "").strip()
CASHFREE_SECRET_KEY = os.getenv("CASHFREE_SECRET_KEY", "").strip()
CASHFREE_WEBHOOK_SECRET = os.getenv("CASHFREE_WEBHOOK_SECRET", "").strip() or CASHFREE_SECRET_KEY
CASHFREE_ENV = os.getenv("CASHFREE_ENV", "SANDBOX").strip().upper() or "SANDBOX"
CASHFREE_API_VERSION = os.getenv("CASHFREE_API_VERSION", "2023-08-01").strip() or "2023-08-01"
CASHFREE_CURRENCY = os.getenv("CASHFREE_CURRENCY", "INR").strip() or "INR"
CASHFREE_VERIFICATION_CLIENT_ID = (
    os.getenv("CASHFREE_VERIFICATION_CLIENT_ID", "").strip() or CASHFREE_APP_ID
)
CASHFREE_VERIFICATION_CLIENT_SECRET = (
    os.getenv("CASHFREE_VERIFICATION_CLIENT_SECRET", "").strip() or CASHFREE_SECRET_KEY
)
CASHFREE_VERIFICATION_ENV = (
    os.getenv("CASHFREE_VERIFICATION_ENV", "").strip().upper() or CASHFREE_ENV
)
CASHFREE_VERIFICATION_API_VERSION = (
    os.getenv("CASHFREE_VERIFICATION_API_VERSION", "2024-12-01").strip() or "2024-12-01"
)
CASHFREE_PHONE_OTP_ENABLED = env_bool("CASHFREE_PHONE_OTP_ENABLED", True)
CASHFREE_PAYOUT_CLIENT_ID = os.getenv("CASHFREE_PAYOUT_CLIENT_ID", "").strip()
CASHFREE_PAYOUT_CLIENT_SECRET = os.getenv("CASHFREE_PAYOUT_CLIENT_SECRET", "").strip()
CASHFREE_PAYOUT_WEBHOOK_SECRET = (
    os.getenv("CASHFREE_PAYOUT_WEBHOOK_SECRET", "").strip() or CASHFREE_PAYOUT_CLIENT_SECRET
)
CASHFREE_PAYOUT_API_VERSION = os.getenv("CASHFREE_PAYOUT_API_VERSION", "2024-01-01").strip() or "2024-01-01"
PAYMENT_GST_ENABLED = env_bool("PAYMENT_GST_ENABLED", False)
PAYMENT_GST_PERCENT = os.getenv("PAYMENT_GST_PERCENT", "18").strip() or "18"
PAYMENT_INVOICE_PREFIX = os.getenv("PAYMENT_INVOICE_PREFIX", "INV").strip() or "INV"

IMAGEKIT_PRIVATE_KEY = os.getenv("IMAGEKIT_PRIVATE_KEY", "").strip()
IMAGEKIT_URL_ENDPOINT = os.getenv("IMAGEKIT_URL_ENDPOINT", "").strip().rstrip("/")
IMAGEKIT_UPLOAD_BASE_FOLDER = os.getenv("IMAGEKIT_UPLOAD_BASE_FOLDER", "/arenadinner").strip() or "/arenadinner"
GOOGLE_OAUTH_CLIENT_IDS = [
    client_id.strip()
    for client_id in os.getenv(
        "GOOGLE_OAUTH_CLIENT_IDS",
        os.getenv("GOOGLE_OAUTH_CLIENT_ID", ""),
    ).split(",")
    if client_id.strip()
]

FACEBOOK_APP_ID = os.getenv("FACEBOOK_APP_ID", "").strip()
FACEBOOK_APP_SECRET = os.getenv("FACEBOOK_APP_SECRET", "").strip()
DISCORD_CLIENT_ID = os.getenv("DISCORD_CLIENT_ID", "").strip()
DISCORD_CLIENT_SECRET = os.getenv("DISCORD_CLIENT_SECRET", "").strip()
DISCORD_OAUTH_REDIRECT_URIS = [
    redirect_uri.strip()
    for redirect_uri in os.getenv(
        "DISCORD_OAUTH_REDIRECT_URIS",
        f"{APP_BASE_URL}/auth/discord-callback.html",
    ).split(",")
    if redirect_uri.strip()
]

REDIS_URL = os.getenv("REDIS_URL", "redis://127.0.0.1:6379/0").strip()
RATE_LIMIT_FAIL_CLOSED = env_bool("RATE_LIMIT_FAIL_CLOSED", True)
RATE_LIMIT_BACKEND_FAILURE_RETRY_AFTER_SECONDS = env_int("RATE_LIMIT_BACKEND_FAILURE_RETRY_AFTER_SECONDS", 60)
OBS_SLOW_REQUEST_MS = env_int("OBS_SLOW_REQUEST_MS", 800)
ASYNC_DB_ENABLED = env_bool("ASYNC_DB_ENABLED", False)
ASYNC_DB_POOL_MIN_SIZE = int(os.getenv("ASYNC_DB_POOL_MIN_SIZE", "1"))
ASYNC_DB_POOL_MAX_SIZE = int(os.getenv("ASYNC_DB_POOL_MAX_SIZE", "10"))
ASYNC_DB_CONNECT_TIMEOUT = int(os.getenv("ASYNC_DB_CONNECT_TIMEOUT", "2"))
ASYNC_DB_COMMAND_TIMEOUT = int(os.getenv("ASYNC_DB_COMMAND_TIMEOUT", "5"))

if "channels" in INSTALLED_APPS:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {
                "hosts": [REDIS_URL],
            },
        }
    }

CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL
CELERY_TASK_ALWAYS_EAGER = env_bool("CELERY_TASK_ALWAYS_EAGER", False)
CELERY_TASK_TIME_LIMIT = int(os.getenv("CELERY_TASK_TIME_LIMIT", "120"))
CELERY_TASK_SOFT_TIME_LIMIT = int(os.getenv("CELERY_TASK_SOFT_TIME_LIMIT", "90"))
CELERY_BEAT_SCHEDULE = {
    "support-auto-close-inactive": {
        "task": "support.tasks.auto_close_inactive_support_tickets",
        "schedule": timedelta(hours=1),
    },
    "support-notify-sla-breaches": {
        "task": "support.tasks.notify_sla_breach_support_tickets",
        "schedule": timedelta(minutes=10),
    },
    "dashboards-refresh-recent-daily-finance-summaries": {
        "task": "dashboards.refresh_recent_daily_finance_summaries",
        "schedule": timedelta(minutes=30),
    },
    "tournaments-process-match-schedule-reminders": {
        "task": "tournaments.process_match_schedule_reminders",
        "schedule": timedelta(minutes=5),
    },
    "tournaments-mark-overdue-open": {
        "task": "tournaments.mark_overdue_open_tournaments",
        "schedule": timedelta(minutes=10),
    },
}
