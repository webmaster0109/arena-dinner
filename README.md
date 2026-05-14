# Esports Tournament Platform

Production-oriented esports tournaments platform with:
- React + Vite frontend (`frontend/`)
- Django + DRF backend (`backend/`)
- JWT auth, tournament management, leaderboards, organizer/admin dashboards, referral + season pass APIs

## 1) Backend Setup

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env

# One-time local PostgreSQL setup, if this DB/user does not already exist.
../scripts/setup-local-postgres.sh

.venv/bin/python manage.py migrate
# HTTP dev server
.venv/bin/python manage.py runserver 0.0.0.0:8000

# HTTPS dev server (when using local certs)
.venv/bin/python manage.py runserver_plus 0.0.0.0:8000 \
  --cert-file certs/localhost+2.pem \
  --key-file certs/localhost+2-key.pem
```

## 2) Frontend Setup

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Frontend uses `VITE_API_BASE_URL=/api` and proxies API requests to `VITE_BACKEND_ORIGIN`
(default: `http://localhost:8000`) via Vite dev server. Use `http://localhost:8000`
with Django `runserver`; only use `https://localhost:8000` when you intentionally
start Django with local TLS, such as `runserver_plus --cert-file ...`.

Google login/registration requires:
- backend `.env`: `GOOGLE_OAUTH_CLIENT_IDS=<your-web-client-id>`
- frontend `.env`: `VITE_GOOGLE_CLIENT_ID=<your-web-client-id>`

Secret hygiene:
- Keep real values only in ignored local `.env` files or provider-managed environment variables.
- Do not commit API keys, passwords, tokens, client secrets, database credentials, SMTP credentials, or webhook secrets.
- If a real key was committed or shared, rotate it in the provider dashboard before using the app in production.

Production safety:
- `DJANGO_SECRET_KEY` and `DJANGO_JWT_SIGNING_KEY` are mandatory, must be distinct, and must not use example placeholders.
- `DJANGO_DEBUG` defaults to `False`; set it to `True` only for local development.
- Do not use wildcard `DJANGO_ALLOWED_HOSTS` outside debug mode.
- Forwarded proxy headers are ignored unless `DJANGO_TRUST_PROXY_HEADERS=true` and `DJANGO_TRUSTED_PROXY_IPS` names the trusted reverse proxy IPs/CIDRs.
- Rate-limited login, registration, OTP, payment, withdrawal, KYC, and support actions fail closed when Redis is unavailable unless `RATE_LIMIT_FAIL_CLOSED=false` is explicitly set.
- Auth uses HttpOnly JWT cookies. For plain HTTP local development, set `JWT_COOKIE_SECURE=false`; keep it `true` for HTTPS and production.
- Set `DJANGO_WEBSOCKET_ALLOWED_ORIGINS` to the exact browser origins allowed to open WebSockets.
- Support WebSockets use the same HttpOnly JWT cookies as API requests. Keep frontend/API on the same site when possible; for truly cross-site deployments configure `JWT_COOKIE_SAMESITE=None`, `JWT_COOKIE_SECURE=true`, and the correct `JWT_COOKIE_DOMAIN`.

## 3) Quality Checks

```bash
cd frontend && npm run lint
cd frontend && npm run typecheck
cd frontend && npm run build
cd backend && .venv/bin/python manage.py check
```

## 4) Production VPS Deploy

Use the Docker-based VPS setup in [docs/production-vps.md](docs/production-vps.md).
For AWS EC2, use [docs/aws-ec2-deploy.md](docs/aws-ec2-deploy.md).

Quick command flow on the VPS:

```bash
sudo ./deploy/bootstrap-ubuntu.sh
make prod-env
# edit .env.prod completely before continuing
make ssl-init
make deploy
```
