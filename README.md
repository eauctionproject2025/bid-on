# Bid On — Online Auction System

Full-stack e-auction platform (**Next.js** + **Express** + **PostgreSQL**) with real-time bidding and an admin panel.

## Live

| Service | URL |
|---------|-----|
| **Website** | https://bid-on.onrender.com |
| API | https://bid-on-api.onrender.com |
| Health | https://bid-on-api.onrender.com/api/health |
| API docs | https://bid-on-api.onrender.com/api/docs |
| Database | Neon PostgreSQL 16 (Singapore, direct connection) |

Current live hosting: **frontend + API on Render, database on Neon (Singapore)**. See [docs/DEPLOY.md](docs/DEPLOY.md).

> Free Render instances sleep after ~15 minutes idle — the first request after wake can take up to a minute.

## Stack

| Layer | Tech |
|-------|------|
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind |
| Backend | Express, Prisma, Socket.IO |
| Database | PostgreSQL |
| Payments | Stripe Checkout (test) or local sim if no key |
| Auth | JWT + email verification link |

## Frontend libraries

- **Axios** — HTTP client for the API
- **Tailwind CSS** — styling
- **React Hook Form** + Zod — form state and validation
- **TanStack Query** — server state, caching, mutations
- **Vitest** — unit / client tests (`npm run test` in `frontend/`)

## Backend tests

```bash
cd backend
npm test   # Vitest + Supertest (needs Postgres + seed data)
```

## Prerequisites

- Node.js **20+** (22 recommended)
- PostgreSQL **16** (or Docker Desktop for `docker compose`)

## Clone and run locally

```bash
git clone https://github.com/eauctionproject2025/bid-on.git
cd bid-on
```

### Option A — setup script

**Windows (PowerShell):**

```powershell
./scripts/setup-local.ps1
```

**macOS / Linux:**

```bash
chmod +x scripts/setup-local.sh
./scripts/setup-local.sh
```

Then start API + UI in two terminals:

```bash
cd backend && npm run dev      # http://localhost:4000
cd frontend && npm run dev     # http://localhost:3000
```

### Option B — manual steps

```bash
# 0) Database (Docker) — skip if Postgres already runs on :5432
docker compose up -d

# 1) Backend
cd backend
cp .env.example .env          # edit DATABASE_URL / JWT_SECRET if needed
npm install --include=dev
npx prisma migrate deploy     # or: npx prisma migrate dev
npm run db:seed
npm run dev                   # http://localhost:4000

# 2) Frontend (new terminal)
cd frontend
cp .env.example .env.local    # NEXT_PUBLIC_API_URL=http://localhost:4000
npm install --include=dev
npm run dev                   # http://localhost:3000
```

### Registration without email (local development only)

In **local development** (`NODE_ENV` not `production`), if Resend/SMTP is not configured the API returns a verification link and the UI shows an **Open verification link** button on `/auth/verify`, so no real inbox is needed for local demos.

In **production** the verification link / password-reset OTP is **never** returned in the API response (account-takeover protection). Production registration and password reset therefore require working email delivery (Resend or SMTP) configured in the API environment.

### Diagrams (thesis pack)

Editable sources: `docs/diagrams/source/` (`.mmd`, `.puml`, `.drawio`).

```bash
cd docs/diagrams
python -m http.server 8765
# open http://127.0.0.1:8765/view-diagrams.html
```

Full map: [`docs/diagrams/README.md`](docs/diagrams/README.md). Thesis DOCX: [`docs/final-report/project-report.docx`](docs/final-report/project-report.docx).

## Demo accounts

| Email | Password | Role |
|-------|----------|------|
| admin@bidon.local | Password1 | Admin |
| seller@bidon.local | Password1 | Seller |
| buyer@bidon.local | Password1 | Buyer |

> ⚠️ **Demo credentials are public** (this README + the login page) and the repository is public. They exist only for the academic presentation. **After the presentation, rotate the demo passwords (or set `DEMO_PASSWORD` / disable `SEED_DEMO`) and/or make the repository private** before any real use. Never reuse these passwords elsewhere.

## Features

- Register / login with email verification (on-screen link in local development only; production requires configured email)
- Forgot password via email OTP (`/auth/forgot` → `/auth/reset`)
- Seller listings with image upload → **admin approval**
- Live auctions with countdown + Socket.IO bid updates
- Watchlist, dashboard (bids / listings / transactions)
- Stripe checkout for winners, held in escrow until receipt, the post-shipment hold ends, or an admin resolves a dispute
- Admin: KPIs, charts, approve/reject, suspend users, CSV export

## Stripe sandbox payments

Checkout already uses **Stripe Checkout Sessions**. With no secret key, payments are simulated.

### 1) Put test keys in `backend/.env`

```env
STRIPE_SECRET_KEY="rkcs_test_... or sk_test_..."
STRIPE_CURRENCY="usd"
STRIPE_WEBHOOK_SECRET=""   # optional for local; see step 3
FRONTEND_URL="http://localhost:3000"
```

Create a throwaway sandbox (keys printed once):

```bash
npx @stripe/cli sandbox create --from-git --non-interactive
```

Or copy a **test** secret from the [Stripe Dashboard (test mode)](https://dashboard.stripe.com/test/apikeys).

### 2) Restart the API

```bash
cd backend
npm run dev
```

### 3) (Recommended) Forward webhooks locally

```bash
npx @stripe/cli listen --forward-to localhost:4000/api/payments/webhook
```

Copy the `whsec_...` value into `STRIPE_WEBHOOK_SECRET` and restart the API.

Without `stripe listen`, Bid On still places the payment in escrow when you return from Checkout (`/api/payments/session-status`). The auction is marked sold only after the buyer confirms receipt, the 7-day hold after shipment ends, or an admin releases the funds. A buyer can open a dispute while funds are held; an admin then releases them to the seller or refunds the buyer.

### 4) Pay with a test card

1. Log in as a **buyer** who won an **ended** auction  
2. Open the lot → **Pay now** → **Pay with Stripe (test)**  
3. Card: `4242 4242 4242 4242` · any future expiry · any CVC · any ZIP  

Declined: `4000 0000 0000 9995`

### Env notes

**Backend** (`backend/.env`):

- `DATABASE_URL` — PostgreSQL connection string
- `JWT_SECRET` — signing secret
- `FRONTEND_URL` — CORS origin (default `http://localhost:3000`)
- `STRIPE_SECRET_KEY` — test/sandbox secret (empty = simulate)
- `STRIPE_WEBHOOK_SECRET` — from `stripe listen` or Dashboard
- `STRIPE_CURRENCY` — `usd` for sandboxes; `bdt` when enabled
- `RESEND_API_KEY` — preferred email delivery over HTTPS ([Resend](https://resend.com)). Use when Gmail SMTP is blocked. Free test: `RESEND_FROM="Bid On <onboarding@resend.dev>"` and send only to the email on your Resend account.
- `SMTP_*` — optional Gmail/SMTP fallback; many ISPs block ports 587/465.
- Without Resend or working SMTP, the API returns `verifyUrl` for the on-screen verification button **in local development only**. In production it never returns `verifyUrl`/`devOtp`, so email (Resend or SMTP) **must** be configured for registration/password reset.
- `SEED_DEMO=true` — opt-in academic demo seed on API startup: upserts demo accounts/categories and ensures live demo lots exist on a fresh database. Disable (and rotate demo passwords) before any real launch.
- Forgot password: `/auth/forgot` → OTP email → `/auth/reset`

**Frontend** (`frontend/.env.local`):

- `NEXT_PUBLIC_API_URL=http://localhost:4000`

## Deploy (Render + Neon)

See **[docs/DEPLOY.md](docs/DEPLOY.md)** for production deploy. Current live architecture:

- Frontend → Render web service `bid-on` (`frontend/` root)
- Backend → Render web service `bid-on-api` (`backend/` root, [`render.yaml`](render.yaml))
- Database → Neon PostgreSQL 16, Singapore (direct, non-pooled `DATABASE_URL` set in the Render dashboard, never in Git)
- Env pairing: `NEXT_PUBLIC_API_URL` ↔ `FRONTEND_URL`; `SEED_DEMO=true` seeds demo data on a fresh database
