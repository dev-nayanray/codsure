# CODSure build plan

## Goal
Cut failed cash-on-delivery deliveries for WooCommerce stores (first market Bangladesh, then South Asia, Gulf, North Africa)
by confirming each COD order with the buyer before it ships and scoring its risk from past outcomes.

## Architecture

```
Buyer ──checkout──> WooCommerce + CODSure plugin ──signed HTTPS──> CODSure service (Cloudflare Worker + D1)
  │                     ▲  order held "Awaiting COD confirmation"     │  risk score, confirm token
  │                     └──────── signed callback (confirmed/cancelled/expired/remind)
  └── confirm page /c/:token  or  WhatsApp message to the store ──────┘
Store owner ── dashboard (React, served by the Worker) ── /api/*
```

- Every plugin→service and service→store request is signed: HMAC-SHA256 over `timestamp.nonce.METHOD.path.body`,
  5 minute clock window, nonces stored to block replays.
- Store API secrets are encrypted at rest (AES-GCM). Buyer phone, email, IP and address are stored only as keyed hashes
  (plus last 4 phone digits for display), and history is never shared between stores.
- The plugin fails open: if the service is down or the plan limit is reached, orders go through as normal COD.
- Cron every 10 minutes: reminder after `reminder_hours` (default 2), expiry after `expire_hours` (default 24), callback retries.

## Order lifecycle (service)

`pending → confirmed | cancelled | expired`, `confirmed → delivered | refused`, plus `blocked` (blocklist) and `allowed`
(low risk auto-allow, off by default). Staff can override from WooCommerce or the dashboard.

WooCommerce side: COD orders go to `wc-cod-pending` (stock reserved), become `processing` on confirm, `cancelled` on
cancel or expiry, and staff can mark `wc-cod-refused` when the parcel comes back, which teaches the service.

## Risk score (0-100; low < 30, medium 30-59, high ≥ 60)

| Signal | Points |
| --- | --- |
| Phone or address on the store blocklist | 100, blocked |
| Phone number invalid / looks fake | +30 / +25 |
| Refused deliveries before (same phone, this store) | +25 each, max 50 |
| Cancelled before | +10 each, max 20 |
| Orders from same phone in last 24h | +15 each, max 30 |
| 2+ orders from same IP in last hour | +15 |
| Junk address (placeholder, keyboard mash, too short) | up to +25 |
| Disposable email | +10 |
| Total over 3× store average | +10 |
| Delivered before | −10 each, max −30 |
| New customer | +5 |

Store settings can auto-block above a score, auto-allow below a score, or hide COD at checkout above a score.

## Service API (plugin, HMAC signed)

- `GET /v1/store` – connection check, plan and usage
- `POST /v1/orders` – register a COD order, returns code, score, level, action, confirm URL, WhatsApp URL (idempotent per WC order id)
- `GET /v1/orders/:code` – status
- `POST /v1/orders/:code/status` – confirmed | cancelled | delivered | refused
- `POST /v1/precheck` – score before checkout, says whether to hide COD

Buyer: `GET /c/:token`, `POST /c/:token/confirm`, `POST /c/:token/cancel`.
Dashboard (`/api`, session cookie, JSON only): signup, login, logout, me, keys/rotate, settings, stats, orders,
orders/:code/status, blocklist. Billing: `POST /webhooks/billing/paddle`.

## Confirmation channel

Buyer-started WhatsApp (wa.me link with a prefilled message to the store's own number) plus the confirm page and email.
This is free. Sending WhatsApp templates from a Business account is paid per message since 2026, so it is phase 2 and
needs a Meta Business account.

## Plans (draft)

Free 50 orders/month, Starter 500 ($9), Growth 5,000 ($29), Pro unlimited ($59). Over the limit the plugin fails open.

## Payment provider (checked 14 Dec 2026, providers' own pages)

- Paddle: Bangladesh is not on its excluded list; pays monthly by wire or Payoneer, $100 minimum. Webhook handler already written.
- Freemius: lists Bangladesh as supported; built for WordPress plugins; payouts by PayPal, Payoneer, wire or Wise.
- Polar: lists Bangladesh through Stripe Connect Express (may be invite only).
- Creem: Bangladesh local bank payout only, fee the higher of $7 or 1%.
- Dodo Payments: not open to new Bangladeshi merchants.
- Stripe direct: cannot pay out to Bangladesh.

Billing sits behind `applyPlan()` so the provider can be swapped.

## Tested on a real store (14 Dec 2026)

WordPress 7.2, WooCommerce 11.3.2 (block checkout, HPOS), MariaDB, local service. Passed:
guest COD checkout held as "Awaiting COD confirmation" with stock reserved; buyer email with confirm and WhatsApp
buttons; confirm box on the thank-you page; buyer confirm → order Processing with a note; buyer cancel → Cancelled
and stock restored; bulk "COD refused" from the orders list → next order from that phone scored 55 (medium);
blocklisted phone refused COD at checkout; risk column, risk box and order actions on the order screen;
settings page connects and shows the plan.

Fixed from this test: staff status changes now reach the service at once (they waited for a background job, so a
quick reorder was scored without the refusal); the confirmation rate now counts buyers who confirmed and later refused.

## Not done yet

- Classic (shortcode) checkout not tried yet; block checkout was.
- Emails were logged, not sent; check them in a real mail client.
- On block themes the confirm box shows below the addresses on the thank-you page; moving it to the top would be better.
- A refused parcel keeps its stock reduced; decide whether "COD refused" should restock.
- Paddle webhook tested only with a self-made signature, not with live Paddle.
- Dashboard not checked in a real browser yet.
- Password reset email, team members, courier integrations (Pathao, Steadfast, RedX) for delivered/refused status.

## Launch checklist (each needs Nayan's yes)

1. Pick and buy a domain; confirm the product name.
2. Create the Cloudflare D1 database and deploy the Worker; set secrets with `wrangler secret put`.
3. Open the payment provider account (Paddle or Freemius) and add price ids.
4. Submit the plugin to WordPress.org (or sell it directly first).
5. Phase 2: Meta WhatsApp Business account for automatic messages.
