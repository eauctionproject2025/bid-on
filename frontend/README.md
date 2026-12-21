# Bid On — Frontend

Next.js 15 (App Router) + TypeScript + Tailwind frontend for **Bid On**, the
e-auction platform. Full project overview, demo accounts, setup and deploy
notes live in the root [README](../README.md) and
[docs/DEPLOY.md](../docs/DEPLOY.md).

## Run locally

```bash
cp .env.example .env.local   # NEXT_PUBLIC_API_URL=http://localhost:4000
npm install --include=dev
npm run dev                  # http://localhost:3000
```

The API must be running first (`cd ../backend && npm run dev`).
`NEXT_PUBLIC_API_URL` is the API origin with no trailing slash
(production: `https://bid-on-api.onrender.com`).

## Notes

- Server state: TanStack Query; forms: React Hook Form + Zod; HTTP: Axios.
- Live bid updates arrive over Socket.IO from the API.
- Tests: `npm run test` (Vitest).
- Production deploy: Render web service `bid-on`, root directory `frontend/`
  (see root `render.yaml`).
