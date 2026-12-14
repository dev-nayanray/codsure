# Deploying CODSure to Cloudflare

Everything here fits Cloudflare's free plan to start (Workers, D1, cron triggers).
The service can run on a free `workers.dev` address first; add a custom domain later.

## 1. Database

Already done (15 Dec 2026): the D1 database `codsure` exists in the Cloudflare account (APAC), its id is in
`worker/wrangler.toml`, and the schema (`0001_init.sql`) is applied and recorded, so
`npx wrangler d1 migrations apply codsure --remote` reports nothing to apply. Run that command after any new migration.

Sign in once on your computer: `cd worker && npx wrangler login`.

## 2. Secrets

Generate three long random values (for example `openssl rand -base64 32`) and set them. Never reuse the ones in `.dev.vars`.

```
npx wrangler secret put APP_SECRET
npx wrangler secret put ENCRYPTION_KEY
npx wrangler secret put BILLING_WEBHOOK_SECRET
```

`ENCRYPTION_KEY` encrypts store API secrets; if it is lost, every store must rotate its key. Keep a copy somewhere safe.

## 3. Build the dashboard and deploy

```
cd ../dashboard && npm install && npm run build
cd ../worker && npm install --legacy-peer-deps
npx wrangler deploy
```

`APP_URL` in `wrangler.toml` is already `https://codsure.top`, so confirm links point there.
Wrangler also prints a `workers.dev` address you can use for a first check:
open `<address>/health` (should show `{"ok":true}`).

## 4. Connect codsure.top

1. Buy codsure.top at any registrar, then add it to Cloudflare (Add a domain, free plan) and change the
   nameservers at the registrar to the two Cloudflare gives you.
2. Workers & Pages > codsure > Settings > Domains & Routes > Add > Custom domain > `codsure.top`.
3. Email > Email Routing: forward `support@codsure.top` to your own inbox (the site links to it).
4. Check `https://codsure.top/health`, the home page, `/pricing`, `/terms`, `/privacy`, `/refunds` and `/app/`.

The public site is plain HTML in `worker/public` (index, pricing, terms, privacy, refunds, 404). The dashboard
builds into `worker/public/app`. Fill in the bracketed details in terms, privacy and refunds before applying to Paddle.

## 5. Billing (after the site is live)

Paddle reviews a live website before approving an account: it needs a pricing page, terms, privacy policy and
refund policy on your own domain. Once approved, create the four prices, then set in `[vars]`:
`PADDLE_PRICE_STARTER`, `PADDLE_PRICE_GROWTH`, `PADDLE_PRICE_PRO`, and point the Paddle webhook at
`<address>/webhooks/billing/paddle` with its secret as `BILLING_WEBHOOK_SECRET`.
