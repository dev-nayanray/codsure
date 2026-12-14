// Subscription webhooks from the payment provider (merchant of record).
// Written for Paddle Billing's signature format; NOT tested against a live Paddle account yet.
// Provider choice is still open (Paddle or Freemius), so plan changes go through applyPlan().
import { Hono } from 'hono';
import { hmacHex, safeEqual } from '../lib/crypto';
import { logEvent } from '../db';
import type { Env } from '../types';

export const billing = new Hono<{ Bindings: Env }>();

export async function applyPlan(env: Env, storeId: string, plan: string, status: string, customerId?: string) {
  await env.DB.prepare('UPDATE stores SET plan = ?, plan_status = ?, billing_customer_id = COALESCE(?, billing_customer_id) WHERE id = ?')
    .bind(plan, status, customerId ?? null, storeId)
    .run();
  await logEvent(env, storeId, null, 'plan_changed', { plan, status });
}

/** Paddle-Signature: "ts=1671552777;h1=<hex hmac of `${ts}:${rawBody}`>" */
export async function verifyPaddleSignature(secret: string, header: string, raw: string, nowS = Date.now() / 1000) {
  const parts = Object.fromEntries(header.split(';').map((p) => p.split('=') as [string, string]));
  if (!parts.ts || !parts.h1) return false;
  if (Math.abs(nowS - Number(parts.ts)) > 300) return false;
  return safeEqual(await hmacHex(secret, `${parts.ts}:${raw}`), parts.h1);
}

billing.post('/paddle', async (c) => {
  const secret = c.env.BILLING_WEBHOOK_SECRET;
  if (!secret) return c.json({ error: 'billing_not_configured' }, 503);
  const raw = await c.req.text();
  if (!(await verifyPaddleSignature(secret, c.req.header('paddle-signature') ?? '', raw))) {
    return c.json({ error: 'bad_signature' }, 401);
  }
  const evt = JSON.parse(raw) as {
    event_type: string;
    data: { status?: string; customer_id?: string; custom_data?: { store_id?: string }; items?: { price?: { id?: string } }[] };
  };
  const storeId = evt.data?.custom_data?.store_id;
  if (!storeId || !evt.event_type?.startsWith('subscription.')) return c.json({ ok: true, ignored: true });
  const priceToPlan: Record<string, string> = {};
  if (c.env.PADDLE_PRICE_STARTER) priceToPlan[c.env.PADDLE_PRICE_STARTER] = 'starter';
  if (c.env.PADDLE_PRICE_GROWTH) priceToPlan[c.env.PADDLE_PRICE_GROWTH] = 'growth';
  if (c.env.PADDLE_PRICE_PRO) priceToPlan[c.env.PADDLE_PRICE_PRO] = 'pro';
  const priceId = evt.data.items?.[0]?.price?.id ?? '';
  const status = evt.data.status ?? 'active';
  const plan = ['canceled', 'paused'].includes(status) ? 'free' : priceToPlan[priceId] ?? 'free';
  await applyPlan(c.env, storeId, plan, status === 'past_due' ? 'past_due' : 'active', evt.data.customer_id);
  return c.json({ ok: true });
});
