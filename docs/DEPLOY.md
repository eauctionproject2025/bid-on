# Deploy Bid On — Render (frontend + API) + Neon (database)

Current live architecture (December 2026):

| Piece | Host | Notes |
|-------|------|-------|
| Frontend | Render web service `bid-on` | Root directory `frontend`, region Singapore, https://bid-on.onrender.com |
| Backend API | Render web service `bid-on-api` | Root directory `backend`, region Singapore, https://bid-on-api.onrender.com |
| Database | Neon PostgreSQL 16 | Singapore (AWS Asia Pacific 1), direct (non-pooled) connection |

The Blueprint is [`render.yaml`](../render.yaml) at the repository root. It
defines the two Render web services only — **there is no Render Postgres**.
The previous free Render database (`bid-on-db`) expired and was deleted,
which is why the database moved to Neon (free tier, no 30-day expiry).
Do not re-add a `databases:` block / `fromDatabase` to `render.yaml`:
re-applying the Blueprint would create a new expiring database and could
overwrite the Neon `DATABASE_URL`.

Wire the pieces together:

- Frontend service: `NEXT_PUBLIC_API_URL=https://bid-on-api.onrender.com` (no trailing slash)
- API service: `FRONTEND_URL=https://bid-on.onrender.com` (no trailing slash)
- API service: `DATABASE_URL` = Neon **direct** (non-pooled) connection string, set manually in the Render dashboard (`sync: false` in `render.yaml`), never committed to Git

## Prerequisites

- This repo on GitHub (`master`)
- [Render](https://render.com) account (project account)
- [Neon](https://neon.tech) account (project account), free plan
- The Blueprint generates `JWT_SECRET`. You set `DATABASE_URL` and email env vars in the dashboard.

Free-tier limits (fine for a demo, not for production):

- Render web services sleep after about 15 minutes with no traffic. The first request after sleep can take up to a minute, and the auction-end job pauses while the API service is asleep.
- Uploaded images live on the instance disk (`UPLOAD_DIR=uploads`) and are wiped on the next deploy. A persistent disk needs a paid web service.
- Neon free tier scales to zero when idle; the first query after idle is slower.

## 1. Create the Neon database

1. In the [Neon console](https://console.neon.tech), create a project (e.g. `bid-on`), PostgreSQL 16, region **Singapore**.
2. Open **Connect**, turn **Connection pooling OFF**, and copy the **direct** connection string. Prisma migrations need the direct connection.
3. Keep the string private — it goes only into the Render dashboard, never into Git or chat.

## 2. Deploy the API and frontend on Render

1. Push `master` so GitHub has `render.yaml`.
2. In the [Render Dashboard](https://dashboard.render.com), choose **New → Blueprint**, connect GitHub and select this repository. Render reads `render.yaml` and creates `bid-on` and `bid-on-api` in **Singapore**.
3. On `bid-on-api` → **Environment**, set:
   - `DATABASE_URL` — the Neon direct connection string from step 1
   - `SEED_DEMO=true` — academic demo seed on startup: upserts demo accounts/categories and ensures live demo lots exist on a fresh database (disable and rotate demo passwords before any real launch)
   - Email (required in production, see below): `RESEND_API_KEY` + `RESEND_FROM`, or the `SMTP_*` variables
4. Deploy (Blueprint apply, or **Manual Deploy → Deploy latest commit** on each service).

Build and start (from the Blueprint):

- API build: `npm install --include=dev && npm run build` (`prisma` and `typescript` are devDependencies)
- API start: `npm start` (`prisma migrate deploy`, then `node dist/index.js`; demo seed runs first when `SEED_DEMO=true`)
- API health check: `/api/health`
- Frontend build: `npm install --include=dev && npm run build`; start: `npm start`; health check: `/`

`PORT` is set by Render. The API listens on `0.0.0.0`.

5. Open `https://bid-on-api.onrender.com/api/health`. Expect `{ "ok": true, "service": "bid-on" }`.
6. API docs: `https://bid-on-api.onrender.com/api/docs`
7. Open `https://bid-on.onrender.com` and log in with a demo account (see root README).

### Email is required in production

In production the API **never** returns verification links or password-reset
OTPs in responses (account-takeover protection), so registration and password
reset only work when email delivery is configured on `bid-on-api`:

- Resend (preferred, HTTPS): `RESEND_API_KEY`, `RESEND_FROM`
  (free test sender `onboarding@resend.dev` only delivers to the Resend
  account email; verify a domain to email arbitrary users), or
- SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
  (e.g. Gmail with an app password)

The on-screen verification link exists in local development only.

### Stripe webhooks (if using Stripe)

In the [Stripe Dashboard](https://dashboard.stripe.com/test/webhooks) (test mode), add:

`https://bid-on-api.onrender.com/api/payments/webhook`

Copy the signing secret into `STRIPE_WEBHOOK_SECRET` on the API service (Environment), add `STRIPE_SECRET_KEY` the same way, and redeploy. Leave both empty to keep simulated payments.

## 3. Smoke test

- [ ] `GET /api/health` on the API returns OK
- [ ] Homepage shows live lots (seeded when `SEED_DEMO=true`)
- [ ] Demo buyer login works and the dashboard loads
- [ ] Register / login from the live site (needs production email configured)
- [ ] Live auction bids update (Socket.IO). Wake the free API first if it has been idle.
- [ ] Stripe checkout (if configured) completes and webhook/session-status marks paid

## Troubleshooting

### Build fails on `tsc` or `prisma`

The build command must install devDependencies:

`npm install --include=dev && npm run build`

Root directory must be `backend` (API) / `frontend` (site), not the repository root.

### Database connection refused / P1001 during migrate

`DATABASE_URL` must be the Neon **direct** (non-pooled) connection string for
the Singapore project, set on `bid-on-api` in the Render dashboard. A P1001
("Can't reach database server") means the URL points at a deleted/expired
database or the wrong host — check the Neon console for the current string.
There is no Render database anymore; do not look for `bid-on-db`.

### CORS or Socket.IO fails

`FRONTEND_URL` on the API must exactly match the frontend origin
(`https://bid-on.onrender.com`), then redeploy the API.

### Registration email never arrives

Production email is not configured (or the Resend free sender can only email
the Resend account address). Set `RESEND_API_KEY`/`RESEND_FROM` or `SMTP_*`
on `bid-on-api` and redeploy. There is no on-screen verification link in
production by design.

## Custom domains (optional)

1. Attach a custom domain to each Render service.
2. Update `FRONTEND_URL` and `NEXT_PUBLIC_API_URL` to the new origins and redeploy each side.
3. Update the Stripe webhook URL if you use Stripe.

## Local vs production env files

| App | Local file | Example |
|-----|------------|---------|
| Backend | `backend/.env` | [`backend/.env.example`](../backend/.env.example) |
| Frontend | `frontend/.env.local` | [`frontend/.env.example`](../frontend/.env.example) |

Never commit real secrets. Production secrets live only in the Render and Neon dashboards.
