# Esports Tournament Platform

Production-oriented esports tournaments platform with:
- React + Vite frontend (`src/`)
- Django + DRF backend (`backend/`)
- JWT auth, tournament management, leaderboards, organizer/admin dashboards, referral + season pass APIs

## 1) Backend Setup

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env
.venv/bin/python manage.py migrate
.venv/bin/python manage.py runserver 0.0.0.0:8000
```

## 2) Frontend Setup

```bash
cp .env.example .env
npm install
npm run dev
```

Frontend expects backend API at `http://localhost:8000/api` by default.

## 3) Quality Checks

```bash
npm run lint
npm run typecheck
npm run build
cd backend && .venv/bin/python manage.py check
```
