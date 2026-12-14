// API used by the WooCommerce plugin. Every request is HMAC-signed with the store's secret.
import { Hono } from 'hono';
import { decrypt, safeEqual, signRequest } from '../lib/crypto';
import { getOrderByCode, getStoreByKey, useNonce } from '../db';
import { computeRisk, hashIdentity, HttpError, registerOrder, setOrderStatus, actionFor } from '../orders';
import { storeSettings, type Env, type Vars } from '../types';
import { PLANS } from '../lib/plans';

export const pluginApi = new Hono<{ Bindings: Env; Variables: Vars }>();

const MAX_SKEW_S = 300;

pluginApi.use('*', async (c, next) => {
  const key = c.req.header('x-codsure-key') ?? '';
  const ts = c.req.header('x-codsure-timestamp') ?? '';
  const sig = c.req.header('x-codsure-signature') ?? '';
  const nonce = c.req.header('x-codsure-nonce') ?? '';
  if (!key || !ts || !sig || !/^[A-Za-z0-9_-]{8,64}$/.test(nonce)) return c.json({ error: 'missing_signature' }, 401);
  if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > MAX_SKEW_S) {
    return c.json({ error: 'stale_timestamp' }, 401);
  }
  const store = await getStoreByKey(c.env, key);
  if (!store) return c.json({ error: 'unknown_key' }, 401);
  const secret = await decrypt(c.env.ENCRYPTION_KEY, store.api_secret_enc);
  const raw = c.req.method === 'GET' ? '' : await c.req.text();
  const url = new URL(c.req.url);
  const expected = await signRequest(secret, ts, nonce, c.req.method, url.pathname + url.search, raw);
  if (!safeEqual(expected, sig)) return c.json({ error: 'bad_signature' }, 401);
  if (!(await useNonce(c.env, `n:${store.id}:${nonce}`, MAX_SKEW_S * 2000))) {
    return c.json({ error: 'replayed_request' }, 401);
  }
  c.set('store', store);
  c.set('storeSecret', secret);
  c.set('rawBody', raw);
  await next();
});

function body<T>(raw: string): T {
  try {
    return JSON.parse(raw || '{}') as T;
  } catch {
    throw new HttpError(400, 'invalid JSON body');
  }
}

pluginApi.get('/store', (c) => {
  const store = c.get('store');
  return c.json({
    id: store.id,
    name: store.name,
    plan: store.plan,
    plan_name: PLANS[store.plan as keyof typeof PLANS]?.name ?? store.plan,
    settings: storeSettings(store),
  });
});

pluginApi.post('/orders', async (c) => {
  const result = await registerOrder(c.env, c.get('store'), body(c.get('rawBody')));
  return c.json(result);
});

pluginApi.get('/orders/:code', async (c) => {
  const order = await getOrderByCode(c.env, c.req.param('code'));
  if (!order || order.store_id !== c.get('store').id) return c.json({ error: 'not_found' }, 404);
  return c.json({
    code: order.code,
    wc_order_id: order.wc_order_id,
    status: order.status,
    action: actionFor(order.status),
    confirm_method: order.confirm_method,
    risk_score: order.risk_score,
    risk_level: order.risk_level,
    risk_reasons: JSON.parse(order.risk_reasons),
  });
});

/** The store reports a change made in WooCommerce (staff confirmed by phone, delivered, refused...). */
pluginApi.post('/orders/:code/status', async (c) => {
  const order = await getOrderByCode(c.env, c.req.param('code'));
  if (!order || order.store_id !== c.get('store').id) return c.json({ error: 'not_found' }, 404);
  const { status, method } = body<{ status: string; method?: string }>(c.get('rawBody'));
  const allowed = ['confirmed', 'cancelled', 'delivered', 'refused'];
  if (!allowed.includes(status)) return c.json({ error: 'invalid_status' }, 400);
  const updated = await setOrderStatus(c.env, order, status, { method: method ?? 'staff', notify: false, source: 'plugin' });
  return c.json({ code: updated.code, status: updated.status });
});

/** Checkout pre-check: should cash on delivery be offered to this buyer? */
pluginApi.post('/precheck', async (c) => {
  const store = c.get('store');
  const input = body<{ phone?: string; email?: string; ip?: string }>(c.get('rawBody'));
  const s = storeSettings(store);
  const ids = await hashIdentity(c.env, s.default_country, input);
  const risk = await computeRisk(c.env, store, { wc_order_id: 'precheck', total: 0, ...input }, ids);
  const hide = risk.blocked || (s.hide_cod_threshold > 0 && risk.score >= s.hide_cod_threshold);
  return c.json({ risk_score: risk.score, risk_level: risk.level, hide_cod: hide, reasons: risk.reasons });
});
