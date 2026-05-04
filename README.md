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
2. **Data Store** → create the tables in [docs/SCHEMA.md](docs/SCHEMA.md):
   `Cards`, `Purchases`, `Payments`, `AuditLogs`, `Incomes`, `ShareTokens`.
3. **Web Client** → ensure it's pointing at `client/dist`.

## Mobile (Android & iOS)

The web client is a **PWA** — users can install it as a home-screen app today
without an app-store binary:

- **iOS**: open the site in Safari → Share → *Add to Home Screen*.
- **Android**: open the site in Chrome → menu → *Install app* / *Add to Home screen*.

Once installed, the app launches full-screen, works offline (read-only), and
supports push notifications if you wire them up later.

For native binaries (Play Store / App Store), wrap the existing build with
[Capacitor](https://capacitorjs.com):

```bash
npm install --save-dev @capacitor/cli @capacitor/core @capacitor/ios @capacitor/android
npx cap init "Money Manager" com.example.moneymanager --web-dir client/dist
npm run -w client build
npx cap add ios && npx cap add android
npx cap copy
npx cap open ios     # Xcode
npx cap open android # Android Studio
```

The same React build runs unchanged inside Capacitor's WebView.

## Sharing

Generate read-only share links from the **Share** tab. Each link uses a
random URL-safe token and renders a public Dashboard snapshot at
`/app/index.html#share=<token>`. Revoke a link any time from the same tab —
revoked tokens stop resolving server-side.

## Architecture decisions

- All money stored in **paise** (BIGINT, `₹×100`) — no float drift.
- Pending balances and last-payment fields are **derived** from `Purchases - Payments`, never stored.
- Every API request resolves a `user_id` from Catalyst session; **all DB queries are scoped by user_id** server-side. No cross-user leakage possible.
- API is structured as a pure Express factory that accepts an injected `db` + `getUserId(req)` — enables fast in-memory integration tests without any Catalyst dependency.
