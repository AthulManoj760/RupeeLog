# RupeeLog

Classic monochrome, mobile-first personal wealth ledger rebuilt as a full-stack **React + TypeScript + Vite + Tailwind PWA** with a **Django REST Framework + PostgreSQL (Supabase) + Celery/Redis** backend.

## Architecture

| Layer | Choice |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 7, Tailwind CSS v4, installable PWA |
| Backend | Django REST Framework (`backend/`) |
| Database | PostgreSQL (Supabase via `DATABASE_URL`; falls back to SQLite locally) |
| Background jobs | Celery + Redis (`backend/rupeelog/celery.py`, `backend/ledger/tasks.py`) |
| Auto-categorisation | Learned user corrections -> built-in rules -> optional HuggingFace zero-shot |
| Deployment | Docker Compose (`docker-compose.yml`), GitHub Actions (`.github/workflows/ci.yml`) |

### Core Money & Security Guarantees
- **Integer paise everywhere** (`BigIntegerField` in Django, integer `paise` in TypeScript) — never floats.
- **Strict per-user scoping** — every DRF queryset filters to `request.user`.
- **Single canonical date format** across the entire UI: `26 Dec 2026` (months: `Dec 2026`).
- **Accounts with opening balances** (Bank, Cash, Wallet, Credit) so net worth is never misread as debt.

## Screens (Mobile-First Bottom Navigation)
1. **Home** — Net worth across accounts, Safe-to-Spend Today, 80%/100% budget alerts, monthly bar chart, ranked category bars, and savings goals.
2. **Transactions (Ledger)** — Grouped by date, merchant/note primary (no duplicate category label), `⋯` menu for Edit & Delete, search and kind filters.
3. **Add (`+`)** — Quick Add (`"chai 20 gpay"`), full manual entry with optional recurring rule, CSV/PDF bank statement import with SHA-256 duplicate detection, and receipt / UPI screenshot parser.
4. **Splits** — Groups with equal/custom shares, simplified "who owes whom" with `upi://pay` links, and a lent & borrowed ledger.
5. **Insights** — Monthly summary (`"Food is up 30% on last month"`), Ask-Your-Ledger (structured filter + deterministic code math), and upcoming recurring bills.

## Local Development

### Backend (Django REST Framework)
```bash
cd backend
cp .env.example .env
python manage.py migrate
python manage.py test ledger
python manage.py runserver 8000
```

### Frontend (React + TypeScript PWA)
```bash
cp .env.example .env.local
npm install
npm run dev
```

### Quality Checks
```bash
npm run typecheck
npm test
npm run build
```

### Full Stack via Docker Compose
```bash
docker compose up --build
```

## Platform Limits Planned Around
- **Automatic SMS tracking**: Websites cannot read SMS, and Google Play restricts SMS permissions on Android (budgeting apps are only a narrow, review-gated exception). RupeeLog uses Quick Add, statement import, and receipt scan instead.
- **Direct bank linking**: India's Account Aggregator framework serves regulated entities. As a student project, RupeeLog uses CSV/PDF bank statement import with duplicate detection.
