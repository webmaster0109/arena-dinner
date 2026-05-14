# Production VPS Deployment

This deployment runs the full stack in Docker on one Linux VPS:

- Nginx public reverse proxy on ports `80` and `443`
- Certbot with Let's Encrypt certificates
- Vite React frontend served by an internal Nginx container
- Django ASGI backend through Daphne for HTTP and WebSockets
- PostgreSQL 16
- Redis 7 for rate limits, Channels, and Celery
- Celery worker and Celery Beat

For AWS EC2-specific setup, use [aws-ec2-deploy.md](aws-ec2-deploy.md).

## 1. DNS

Point these records to the VPS public IP before requesting certificates:

```text
A      yourdomain.com      <VPS_PUBLIC_IP>
A      www.yourdomain.com  <VPS_PUBLIC_IP>
```

## 2. Server Bootstrap

On a fresh Ubuntu VPS:

```bash
sudo ./deploy/bootstrap-ubuntu.sh
```

This installs Docker Engine, Docker Compose plugin, Git, OpenSSL, enables Docker, and opens only SSH, HTTP, and HTTPS in UFW.

## 3. Environment

Create the production environment file:

```bash
make prod-env
```

Edit `.env.prod` and replace every placeholder. Required values include:

- `DOMAIN`, `WWW_DOMAIN`, `ACME_EMAIL`
- `DJANGO_SECRET_KEY` and `DJANGO_JWT_SIGNING_KEY`
- `DB_PASSWORD` and `REDIS_PASSWORD`
- OAuth client IDs/secrets
- Cashfree production credentials and webhook secrets
- Email provider credentials
- ImageKit credentials

Deploy scripts refuse to run while obvious placeholder values remain in `.env.prod`.

Generate Django secrets with:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(64))"
```

Use two different generated values for `DJANGO_SECRET_KEY` and `DJANGO_JWT_SIGNING_KEY`.

## 4. First Deploy With SSL

For the first production deployment:

```bash
make ssl-init
```

The script builds backend/frontend images, starts PostgreSQL, Redis, Django, and frontend, creates a temporary local certificate so Nginx can boot, obtains a real Let's Encrypt certificate, then reloads Nginx.

For Let's Encrypt staging tests:

```bash
LETSENCRYPT_STAGING=1 make ssl-init
```

After staging succeeds, run again without `LETSENCRYPT_STAGING=1`.

## 5. Normal Updates

After pulling new code:

```bash
make deploy
```

The backend container runs migrations and `collectstatic` on startup. Celery and Celery Beat use the same backend image but do not run migrations.

## 6. Operations

```bash
make ps
make logs
make migrate
make createsuperuser
make backup
make ssl-renew
```

Backups are written under `backups/` and are ignored by Git.

## 7. Webhooks And External URLs

Set external provider callbacks to the public domain:

```text
Cashfree payment webhook: https://yourdomain.com/api/payments/cashfree/webhook/
Cashfree payout webhook:  https://yourdomain.com/api/payments/cashfree/payout-webhook/
Discord redirect URI:     https://yourdomain.com/auth/discord-callback.html
```

`APP_BASE_URL`, `BACKEND_BASE_URL`, `DJANGO_CORS_ALLOWED_ORIGINS`, `DJANGO_CSRF_TRUSTED_ORIGINS`, and `DJANGO_WEBSOCKET_ALLOWED_ORIGINS` must all use the same production HTTPS origin unless you intentionally deploy split frontend/API domains.

## 8. Security Checklist

- Keep `.env.prod` only on the VPS.
- Do not expose PostgreSQL or Redis ports publicly.
- Keep `DJANGO_DEBUG=False`.
- Keep `JWT_COOKIE_SECURE=true`.
- Keep `RATE_LIMIT_FAIL_CLOSED=true`.
- Rotate secrets if any real value was ever committed or pasted into chat.
- Run `make backup` before major deploys or migrations.
