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


SECRET_KEY = os.getenv(
    "DJANGO_SECRET_KEY",
    "change-me-in-production-change-me-in-production",
)
JWT_SIGNING_KEY = os.getenv("DJANGO_JWT_SIGNING_KEY", SECRET_KEY)

if len(JWT_SIGNING_KEY.encode("utf-8")) < 32:
    raise ImproperlyConfigured("DJANGO_JWT_SIGNING_KEY must be at least 32 bytes for HS256.")

DEBUG = env_bool("DJANGO_DEBUG", True)

ALLOWED_HOSTS = [host.strip() for host in os.getenv("DJANGO_ALLOWED_HOSTS", "*").split(",") if host.strip()]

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

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("DB_NAME"),
        "USER": os.getenv("DB_USER"),
        "PASSWORD": os.getenv("DB_PASSWORD"),
        "HOST": os.getenv("DB_HOST"),
        "PORT": os.getenv("DB_PORT", "5432"),
        "OPTIONS": {
            "sslmode": os.getenv("SSL_MODE", "require"),
        },
    }
}

# Replica is optional — only activated when DB_REPLICA_HOST is set.
if os.getenv("DB_REPLICA_HOST"):
    DATABASES["replica"] = {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("DB_REPLICA_NAME", os.getenv("DB_NAME")),
        "USER": os.getenv("DB_REPLICA_USER", os.getenv("DB_USER")),
        "PASSWORD": os.getenv("DB_REPLICA_PASSWORD", os.getenv("DB_PASSWORD")),
        "HOST": os.getenv("DB_REPLICA_HOST"),
        "PORT": os.getenv("DB_REPLICA_PORT", "5432"),
        "OPTIONS": {
            "sslmode": os.getenv("SSL_MODE", "require"),
        },
        "TEST": {
            # Point replica at default DB during test runs — no second DB needed.
            "MIRROR": "default",
        },
    }
    DATABASE_ROUTERS = ["config.db_router.ReplicaRouter"]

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

CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("DJANGO_CSRF_TRUSTED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if origin.strip()
]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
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

APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:5173").rstrip("/")
BACKEND_BASE_URL = os.getenv("BACKEND_BASE_URL", "http://localhost:8000").rstrip("/")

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

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = env_bool("DJANGO_SESSION_COOKIE_SECURE", not DEBUG)
CSRF_COOKIE_SECURE = env_bool("DJANGO_CSRF_COOKIE_SECURE", not DEBUG)

EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
EMAIL_HOST = os.getenv("EMAIL_HOST", "smtp.gmail.com")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", "jenniesep220@gmail.com").strip()
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
RESEND_API_URL = os.getenv("RESEND_API_URL", "https://api.resend.com/emails").strip()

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

REDIS_URL = os.getenv("REDIS_URL", "redis://127.0.0.1:6379/0").strip()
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
