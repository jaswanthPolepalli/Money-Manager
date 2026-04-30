# Money Manager

Multi-user credit-card money management app on Zoho Catalyst (IN datacenter).

- Backend: Catalyst Function (Node.js Advanced I/O, Express) — `functions/api/`
- Frontend: React + Vite PWA — `client/`
- Auth: Catalyst Authentication with Google sign-in
- Storage: Catalyst Data Store (tables: `Cards`, `Purchases`, `Payments`)
- Currency: INR (paise stored as BIGINT internally), Timezone: Asia/Kolkata

## Local development

```bash
# Backend tests
cd functions/api
npm install
npm test

# Frontend tests
cd client
npm install
npm test

# Run end-to-end via Catalyst
catalyst serve   # from repo root
```

## Deploy

```bash
catalyst deploy
```

## Catalyst Console one-time setup

1. **Authentication** → enable **Google** federated sign-in. Add your domain to allowed origins.
2. **Data Store** → create three tables (see `docs/SCHEMA.md`).
3. **Web Client** → ensure it's pointing at `client/dist`.

## Architecture decisions

- All money stored in **paise** (BIGINT, `₹×100`) — no float drift.
- Pending balances and last-payment fields are **derived** from `Purchases - Payments`, never stored.
- Every API request resolves a `user_id` from Catalyst session; **all DB queries are scoped by user_id** server-side. No cross-user leakage possible.
- API is structured as a pure Express factory that accepts an injected `db` + `getUserId(req)` — enables fast in-memory integration tests without any Catalyst dependency.
