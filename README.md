# CODSure (provisional name)

Cash-on-delivery confirmation and fraud shield for WooCommerce stores.
New COD orders are held as "Awaiting COD confirmation" until the buyer confirms
(one tap on a link, or a prefilled WhatsApp message to the store). Each order gets
a 0-100 risk score from the store's own history, and staff can see, confirm,
cancel or mark refused orders from WooCommerce or from the dashboard.

Name: CODSure, launching on codsure.top. Public site pages live in `worker/public`; deploy steps are in `docs/DEPLOY.md`.

## Parts

| Folder | What it is |
| --- | --- |
| `worker/` | The service: Cloudflare Worker (Hono) + D1. Plugin API, buyer confirm pages, dashboard API, billing webhook, cron for reminders and expiry. Also serves the built dashboard. |
| `dashboard/` | React + Vite dashboard (sign up, overview, orders, blocklist, settings, connect store). Builds into `worker/public`. |
| `plugin/` | The WordPress plugin (`plugin/codsure`) plus PHPUnit tests. |
| `docs/PLAN.md` | Architecture, data model, API, risk rules, payment provider notes, launch checklist. |

## Run it locally

Needs Node 20+, PHP 7.4+ with curl, Composer.

```
cd worker
npm install --legacy-peer-deps
npx wrangler d1 migrations apply codsure --local
npm run dev                       # http://127.0.0.1:8787
node scripts/seed-demo.mjs        # optional: a demo store with sample orders, prints a login
```

`worker/.dev.vars` holds dev-only secrets (`APP_SECRET`, `ENCRYPTION_KEY`, `BILLING_WEBHOOK_SECRET`). Never use them in production.

Dashboard during development (hot reload, proxies `/api` to the worker):

```
cd dashboard && npm install && npm run dev
npm run build                     # writes to ../worker/public/app (dashboard at /app/)
```

## Tests

```
cd worker && npx vitest run       # 18 tests: unit + full flow in the Workers runtime
cd plugin && composer install
vendor/bin/phpunit --testsuite unit
tests/run-e2e.sh                  # starts wrangler dev + a PHP stand-in store, runs a full round trip
```

## Install the plugin on a store

1. Zip `plugin/codsure` and upload it in WordPress (Plugins > Add New > Upload).
2. Sign up in the dashboard, open Connect store, copy the service URL, API key and secret.
3. In WordPress: WooCommerce > CODSure, paste them, save. The page shows whether the connection works.
4. Set your WhatsApp number in the dashboard settings so buyers can confirm by WhatsApp.
