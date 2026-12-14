# Deploying CODSure to Cloudflare

Everything here fits Cloudflare's free plan to start (Workers, D1, cron triggers).
The service can run on a free `workers.dev` address first; add a custom domain later.

## 1. Database

```
cd worker
npx wrangler login
npx wrangler d1 create codsure
```

Copy the `database_id` it prints into `worker/wrangler.toml` (replace the `0000…` placeholder), then:

```
npx wrangler d1 migrations apply codsure --remote
```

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

Wrangler prints the address, for example `https://codsure.<your-subdomain>.workers.dev`.
Set `APP_URL` in `wrangler.toml` `[vars]` to that address (no trailing slash) and run `npx wrangler deploy` again,
so confirm links in emails point to the live service.

Check: open `<address>/health` (should show `{"ok":true}`), then sign up in the dashboard.

## 4. Custom domain (later)

Add the domain to Cloudflare, then Workers & Pages > codsure > Settings > Domains & Routes > Add custom domain.
Update `APP_URL` and redeploy. Stores keep working because the plugin's Service URL can be changed in its settings.

## 5. Billing (after the site is live)

Paddle reviews a live website before approving an account: it needs a pricing page, terms, privacy policy and
refund policy on your own domain. Once approved, create the four prices, then set in `[vars]`:
`PADDLE_PRICE_STARTER`, `PADDLE_PRICE_GROWTH`, `PADDLE_PRICE_PRO`, and point the Paddle webhook at
`<address>/webhooks/billing/paddle` with its secret as `BILLING_WEBHOOK_SECRET`.
