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
(default: `https://localhost:8000`) via Vite dev server.

Google login/registration requires:
- backend `.env`: `GOOGLE_OAUTH_CLIENT_IDS=<your-web-client-id>`
- frontend `.env`: `VITE_GOOGLE_CLIENT_ID=<your-web-client-id>`

## 3) Quality Checks

```bash
cd frontend && npm run lint
cd frontend && npm run typecheck
cd frontend && npm run build
cd backend && .venv/bin/python manage.py check
```
