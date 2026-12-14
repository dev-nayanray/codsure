import { addressQuality, normalizeAddress, type AddressInput } from './lib/address';
import { decrypt, hmacHex, piiHash, randomCode, randomToken, signRequest } from './lib/crypto';
import { looksFakePhone, normalizePhone } from './lib/phone';
import { monthStart, planLimit } from './lib/plans';
import { isDisposableEmail, scoreOrder, type RiskResult } from './lib/risk';
import {
  getStore, ipOrdersLastHour, isBlocked, logEvent, now, ordersThisMonth, phoneHistory, storeAverageCents,
} from './db';
import { storeSettings, type Env, type OrderRow, type StoreRow } from './types';

export interface RegisterOrderInput {
  wc_order_id: string | number;
  order_number?: string;
  total: number | string;
  currency?: string;
  phone?: string;
  email?: string;
  ip?: string;
  address?: AddressInput;
  callback_url?: string;
}

export type OrderAction = 'hold' | 'allow' | 'block';

export interface RegisterOrderResult {
  code: string;
  action: OrderAction;
  status: string;
  risk_score: number;
  risk_level: string;
  risk_reasons: string[];
  confirm_url: string | null;
  whatsapp_url: string | null;
  expires_at: number;
  limit_reached?: boolean;
}

export async function hashIdentity(env: Env, country: string, input: { phone?: string; email?: string; ip?: string }) {
  const phone = normalizePhone(input.phone, country);
  const email = input.email?.trim().toLowerCase() || null;
  const ip = input.ip?.trim() || null;
  return {
    phone,
    phoneHash: phone.e164 ? await piiHash(env.APP_SECRET, 'phone', phone.e164) : null,
    emailHash: email ? await piiHash(env.APP_SECRET, 'email', email) : null,
    ipHash: ip ? await piiHash(env.APP_SECRET, 'ip', ip) : null,
    email,
  };
}

export async function computeRisk(
  env: Env,
  store: StoreRow,
  input: RegisterOrderInput,
  ids: Awaited<ReturnType<typeof hashIdentity>>,
  excludeOrderId?: string,
): Promise<RiskResult> {
  const [bPhone, bEmail, bIp, hist, ipCount, avg] = await Promise.all([
    isBlocked(env, store.id, 'phone', ids.phoneHash),
    isBlocked(env, store.id, 'email', ids.emailHash),
    isBlocked(env, store.id, 'ip', ids.ipHash),
    phoneHistory(env, store.id, ids.phoneHash, excludeOrderId),
    ipOrdersLastHour(env, store.id, ids.ipHash),
    storeAverageCents(env, store.id),
  ]);
  const addr = input.address ? addressQuality(input.address) : { junk: 0, reasons: [] };
  return scoreOrder({
    phoneValid: ids.phone.valid,
    phoneLooksFake: looksFakePhone(ids.phone.e164),
    blocklisted: { phone: bPhone, email: bEmail, ip: bIp },
    history: { ...hist, sameIpLastHour: ipCount },
    addressJunk: addr.junk,
    addressReasons: addr.reasons,
    disposableEmail: isDisposableEmail(ids.email),
    totalCents: toCents(input.total),
    storeAvgCents: avg,
  });
}

export function toCents(total: number | string | undefined): number {
  const n = typeof total === 'string' ? parseFloat(total) : total ?? 0;
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export async function confirmToken(env: Env, code: string) {
  const sig = (await hmacHex(env.APP_SECRET, `confirm:${code}`)).slice(0, 24);
  return `${code}.${sig}`;
}

export async function codeFromToken(env: Env, token: string): Promise<string | null> {
  const [code, sig] = token.split('.');
  if (!code || !sig) return null;
  const expected = (await confirmToken(env, code)).split('.')[1];
  return expected === sig ? code : null;
}

export function whatsappUrl(number: string, orderNumber: string, code: string) {
  const digits = number.replace(/\D/g, '');
  if (!digits) return null;
  const text = `Hi, I confirm my cash on delivery order #${orderNumber}. Code: ${code}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

async function linksFor(env: Env, store: StoreRow, order: Pick<OrderRow, 'code' | 'wc_order_id' | 'status'>, orderNumber?: string) {
  if (order.status !== 'pending') return { confirm_url: null, whatsapp_url: null };
  const s = storeSettings(store);
  return {
    confirm_url: `${env.APP_URL.replace(/\/$/, '')}/c/${await confirmToken(env, order.code)}`,
    whatsapp_url: s.whatsapp_number ? whatsappUrl(s.whatsapp_number, orderNumber ?? order.wc_order_id, order.code) : null,
  };
}

export function actionFor(status: string): OrderAction {
  return status === 'blocked' ? 'block' : status === 'pending' ? 'hold' : 'allow';
}

export async function registerOrder(env: Env, store: StoreRow, input: RegisterOrderInput): Promise<RegisterOrderResult> {
  const wcId = String(input.wc_order_id ?? '').trim();
  if (!wcId) throw new HttpError(400, 'wc_order_id is required');

  // Idempotent: the plugin may retry after a timeout.
  const existing = await env.DB.prepare('SELECT * FROM orders WHERE store_id = ? AND wc_order_id = ?')
    .bind(store.id, wcId)
    .first<OrderRow>();
  if (existing) return resultFor(env, store, existing, input.order_number);

  const s = storeSettings(store);
  const t = now();

  // Plan limit: fail open so the store never loses an order because of us.
  const used = await ordersThisMonth(env, store.id, monthStart(t));
  if (used >= planLimit(store.plan) || store.plan_status !== 'active') {
    await logEvent(env, store.id, null, 'limit_reached', { wc_order_id: wcId });
    return {
      code: '', action: 'allow', status: 'allowed', risk_score: 0, risk_level: 'low', risk_reasons: ['plan_limit_reached'],
      confirm_url: null, whatsapp_url: null, expires_at: 0, limit_reached: true,
    };
  }

  const ids = await hashIdentity(env, s.default_country, input);
  const risk = await computeRisk(env, store, input, ids);

  let status = 'pending';
  if (risk.blocked || (s.block_threshold > 0 && risk.score >= s.block_threshold)) status = 'blocked';
  else if (s.auto_allow_below > 0 && risk.score < s.auto_allow_below) status = 'allowed';

  const order: OrderRow = {
    id: crypto.randomUUID(),
    store_id: store.id,
    wc_order_id: wcId,
    code: randomCode(8),
    status,
    phone_hash: ids.phoneHash,
    phone_last4: ids.phone.e164 ? ids.phone.e164.slice(-4) : null,
    email_hash: ids.emailHash,
    ip_hash: ids.ipHash,
    address_hash: input.address ? await piiHash(env.APP_SECRET, 'address', normalizeAddress(input.address)) : null,
    total_cents: toCents(input.total),
    currency: (input.currency || s.currency || 'USD').toUpperCase().slice(0, 3),
    risk_score: risk.score,
    risk_level: risk.level,
    risk_reasons: JSON.stringify(risk.reasons),
    confirm_method: null,
    callback_url: sanitizeCallbackUrl(input.callback_url, store.site_url),
    callback_pending: null,
    callback_attempts: 0,
    reminder_sent_at: null,
    created_at: t,
    confirmed_at: null,
    expires_at: t + s.expire_hours * 3600 * 1000,
    remind_at: t + s.reminder_hours * 3600 * 1000,
  };

  await env.DB.prepare(
    `INSERT INTO orders (id, store_id, wc_order_id, code, status, phone_hash, phone_last4, email_hash, ip_hash, address_hash,
       total_cents, currency, risk_score, risk_level, risk_reasons, callback_url, created_at, expires_at, remind_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      order.id, order.store_id, order.wc_order_id, order.code, order.status, order.phone_hash, order.phone_last4,
      order.email_hash, order.ip_hash, order.address_hash, order.total_cents, order.currency, order.risk_score,
      order.risk_level, order.risk_reasons, order.callback_url, order.created_at, order.expires_at, order.remind_at,
    )
    .run();
  await logEvent(env, store.id, order.id, 'order_registered', { status, score: risk.score });
  return resultFor(env, store, order, input.order_number);
}

async function resultFor(env: Env, store: StoreRow, order: OrderRow, orderNumber?: string): Promise<RegisterOrderResult> {
  const links = await linksFor(env, store, order, orderNumber);
  return {
    code: order.code,
    action: actionFor(order.status),
    status: order.status,
    risk_score: order.risk_score,
    risk_level: order.risk_level,
    risk_reasons: JSON.parse(order.risk_reasons),
    ...links,
    expires_at: order.expires_at,
  };
}

/** Only accept callback URLs on the store's own site, so the API can't be used to send requests elsewhere. */
export function sanitizeCallbackUrl(url: string | undefined, siteUrl: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (siteUrl) {
      const site = new URL(siteUrl);
      if (u.hostname !== site.hostname) return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

// ---- Status changes ----
const TRANSITIONS: Record<string, string[]> = {
  pending: ['confirmed', 'cancelled', 'expired', 'delivered', 'refused'],
  allowed: ['confirmed', 'cancelled', 'delivered', 'refused'],
  confirmed: ['cancelled', 'delivered', 'refused'],
  blocked: ['confirmed', 'cancelled'], // staff can override a block
  expired: ['confirmed', 'delivered', 'refused'],
  cancelled: ['confirmed'],
  delivered: ['refused'],
  refused: ['delivered'],
};

export function canTransition(from: string, to: string) {
  return from === to || (TRANSITIONS[from] ?? []).includes(to);
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * Change an order's status.
 * notify: tell the store's plugin (when the change didn't come from the plugin itself).
 */
export async function setOrderStatus(
  env: Env,
  order: OrderRow,
  to: string,
  opts: { method?: string; notify: boolean; source: string },
): Promise<OrderRow> {
  if (!canTransition(order.status, to)) throw new HttpError(409, `cannot move order from ${order.status} to ${to}`);
  if (order.status === to) return order;
  const t = now();
  const confirmedAt = to === 'confirmed' ? t : order.confirmed_at;
  const method = to === 'confirmed' ? opts.method ?? order.confirm_method : order.confirm_method;
  await env.DB.prepare('UPDATE orders SET status = ?, confirmed_at = ?, confirm_method = ? WHERE id = ?')
    .bind(to, confirmedAt, method ?? null, order.id)
    .run();
  await logEvent(env, order.store_id, order.id, 'status', { from: order.status, to, method, source: opts.source });
  const updated = { ...order, status: to, confirmed_at: confirmedAt, confirm_method: method ?? null };
  if (opts.notify && ['confirmed', 'cancelled', 'expired'].includes(to)) {
    await notifyStore(env, updated, to);
  }
  return updated;
}

/** POST a signed event to the store's plugin. On failure keep it queued for the cron retry. */
export async function notifyStore(env: Env, order: OrderRow, event: string): Promise<boolean> {
  if (!order.callback_url) return false;
  const store = await getStore(env, order.store_id);
  if (!store) return false;
  const secret = await decrypt(env.ENCRYPTION_KEY, store.api_secret_enc);
  const body = JSON.stringify({ event, wc_order_id: order.wc_order_id, code: order.code, method: order.confirm_method });
  const ts = String(Math.floor(now() / 1000));
  const nonce = randomToken(16);
  const sig = await signRequest(secret, ts, nonce, 'POST', '/codsure/v1/callback', body);
  let ok = false;
  try {
    const res = await fetch(order.callback_url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-codsure-timestamp': ts,
        'x-codsure-nonce': nonce,
        'x-codsure-signature': sig,
      },
      body,
      signal: AbortSignal.timeout(8000),
    });
    ok = res.ok;
  } catch {
    ok = false;
  }
  await env.DB.prepare(
    `UPDATE orders SET callback_pending = ?, callback_attempts = CASE WHEN ? THEN 0 ELSE callback_attempts + 1 END WHERE id = ?`,
  )
    .bind(ok ? null : event, ok ? 1 : 0, order.id)
    .run();
  await logEvent(env, order.store_id, order.id, ok ? 'callback_ok' : 'callback_failed', { event });
  return ok;
}
