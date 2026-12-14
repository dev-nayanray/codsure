# Deploying CODSure to Cloudflare

Everything here fits Cloudflare's free plan to start (Workers, D1, cron triggers).
The service can run on a free `workers.dev` address first; add a custom domain later.

## 1. Database

Already done (15 Dec 2026): the D1 database `codsure` exists in the Cloudflare account (APAC), its id is in
`worker/wrangler.toml`, and the schema (`0001_init.sql`) is applied and recorded, so
`npx wrangler d1 migrations apply codsure --remote` reports nothing to apply. Run that command after any new migration.

Sign in once on your computer: `cd worker && npx wrangler login`.

## 2. Secrets

Run this three times, once per secret, and paste each output when wrangler asks for the value:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
npx wrangler secret put APP_SECRET
npx wrangler secret put ENCRYPTION_KEY
npx wrangler secret put BILLING_WEBHOOK_SECRET
```

Save the `ENCRYPTION_KEY` value in your password manager. It encrypts each store's API secret; if it is lost,
every store has to rotate its key. Never commit secrets or reuse the ones in `.dev.vars`.

## 3. Deploy

The built dashboard is already in `worker/public/app`, so no build is needed unless you change it.

```
cd worker
npm install --legacy-peer-deps
npx wrangler deploy
```

Wrangler prints the address, for example `https://codsure.<your-subdomain>.workers.dev`. `APP_URL` is empty, so
confirmation links use whatever address a store connects with: the workers.dev address now, codsure.top later.
Check `<address>/health` (should show `{"ok":true}`), the home page and `<address>/app/`.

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
