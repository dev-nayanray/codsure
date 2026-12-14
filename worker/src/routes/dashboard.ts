// JSON API for the merchant dashboard (React app in /public). Cookie session auth.
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { encrypt, hashPassword, piiHash, randomToken, verifyPassword } from '../lib/crypto';
import { normalizePhone } from '../lib/phone';
import { monthStart, planLimit, PLANS } from '../lib/plans';
import { getOrderByCode, getStore, logEvent, now, ordersThisMonth } from '../db';
import { HttpError, setOrderStatus } from '../orders';
import { DEFAULT_SETTINGS, storeSettings, type Env, type StoreRow, type StoreSettings } from '../types';

type DashVars = { store: StoreRow };
export const dashboard = new Hono<{ Bindings: Env; Variables: DashVars }>();

const SESSION_COOKIE = 'cs_session';
const SESSION_DAYS = 14;

async function startSession(c: Context<{ Bindings: Env; Variables: DashVars }, any>, storeId: string) {
  const id = randomToken(32);
  await c.env.DB.prepare('INSERT INTO sessions (id, store_id, expires_at) VALUES (?, ?, ?)')
    .bind(id, storeId, now() + SESSION_DAYS * 86400_000)
    .run();
  setCookie(c, SESSION_COOKIE, id, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_DAYS * 86400,
  });
}

function newApiCredentials() {
  return { key: `cs_live_${randomToken(12)}`, secret: `css_${randomToken(32)}` };
}

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

// CSRF guard: state-changing calls must be JSON from our own page.
dashboard.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && !(c.req.header('content-type') ?? '').includes('application/json')) {
    return c.json({ error: 'json_required' }, 415);
  }
  await next();
});

dashboard.post('/signup', async (c) => {
  const { name, email, password, site_url } = await c.req.json<Record<string, string>>();
  const mail = (email ?? '').trim().toLowerCase();
  if (!name?.trim() || !emailOk(mail)) return c.json({ error: 'name_and_valid_email_required' }, 400);
  if (!password || password.length < 10) return c.json({ error: 'password_min_10_chars' }, 400);
  let site = '';
  if (site_url) {
    try {
      site = new URL(site_url).origin;
    } catch {
      return c.json({ error: 'invalid_site_url' }, 400);
    }
  }
  const exists = await c.env.DB.prepare('SELECT 1 FROM stores WHERE email = ?').bind(mail).first();
  if (exists) return c.json({ error: 'email_taken' }, 409);
  const id = crypto.randomUUID();
  const cred = newApiCredentials();
  await c.env.DB.prepare(
    `INSERT INTO stores (id, name, email, password_hash, site_url, api_key, api_secret_enc, settings, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, name.trim(), mail, await hashPassword(password), site, cred.key, await encrypt(c.env.ENCRYPTION_KEY, cred.secret),
      JSON.stringify(DEFAULT_SETTINGS), now())
    .run();
  await startSession(c, id);
  // The secret is shown once; after this only a rotation reveals a new one.
  return c.json({ id, api_key: cred.key, api_secret: cred.secret }, 201);
});

dashboard.post('/login', async (c) => {
  const { email, password } = await c.req.json<Record<string, string>>();
  const store = await c.env.DB.prepare('SELECT * FROM stores WHERE email = ?')
    .bind((email ?? '').trim().toLowerCase())
    .first<StoreRow>();
  if (!store || !(await verifyPassword(password ?? '', store.password_hash))) {
    return c.json({ error: 'wrong_email_or_password' }, 401);
  }
  await startSession(c, store.id);
  return c.json({ ok: true });
});

// Everything below needs a session.
dashboard.use('*', async (c, next) => {
  const p = new URL(c.req.url).pathname;
  if (p.endsWith('/signup') || p.endsWith('/login')) return next();
  const sid = getCookie(c, SESSION_COOKIE);
  const row = sid
    ? await c.env.DB.prepare('SELECT store_id, expires_at FROM sessions WHERE id = ?').bind(sid).first<{ store_id: string; expires_at: number }>()
    : null;
  if (!row || row.expires_at < now()) return c.json({ error: 'not_signed_in' }, 401);
  const store = await getStore(c.env, row.store_id);
  if (!store) return c.json({ error: 'not_signed_in' }, 401);
  c.set('store', store);
  await next();
});

dashboard.post('/logout', async (c) => {
  const sid = getCookie(c, SESSION_COOKIE);
  if (sid) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

dashboard.get('/me', async (c) => {
  const s = c.get('store');
  const used = await ordersThisMonth(c.env, s.id, monthStart());
  const limit = planLimit(s.plan);
  return c.json({
    id: s.id, name: s.name, email: s.email, site_url: s.site_url, api_key: s.api_key,
    plan: s.plan, plan_name: PLANS[s.plan as keyof typeof PLANS]?.name ?? s.plan, plan_status: s.plan_status,
    usage: { orders_this_month: used, limit: Number.isFinite(limit) ? limit : null },
    settings: storeSettings(s),
  });
});

dashboard.post('/keys/rotate', async (c) => {
  const s = c.get('store');
  const cred = newApiCredentials();
  await c.env.DB.prepare('UPDATE stores SET api_key = ?, api_secret_enc = ? WHERE id = ?')
    .bind(cred.key, await encrypt(c.env.ENCRYPTION_KEY, cred.secret), s.id)
    .run();
  await logEvent(c.env, s.id, null, 'keys_rotated');
  return c.json({ api_key: cred.key, api_secret: cred.secret });
});

dashboard.put('/settings', async (c) => {
  const s = c.get('store');
  const input = await c.req.json<Partial<StoreSettings> & { name?: string; site_url?: string }>();
  const cur = storeSettings(s);
  const num = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const next: StoreSettings = {
    default_country: typeof input.default_country === 'string' && /^[A-Za-z]{2}$/.test(input.default_country) ? input.default_country.toUpperCase() : cur.default_country,
    whatsapp_number: input.whatsapp_number !== undefined ? String(input.whatsapp_number).replace(/\D/g, '').slice(0, 15) : cur.whatsapp_number,
    reminder_hours: num(input.reminder_hours, 1, 72, cur.reminder_hours),
    expire_hours: num(input.expire_hours, 2, 168, cur.expire_hours),
    block_threshold: num(input.block_threshold, 0, 100, cur.block_threshold),
    auto_allow_below: num(input.auto_allow_below, 0, 100, cur.auto_allow_below),
    hide_cod_threshold: num(input.hide_cod_threshold, 0, 100, cur.hide_cod_threshold),
    return_cost: num(input.return_cost, 0, 1_000_000, cur.return_cost),
    currency: typeof input.currency === 'string' && /^[A-Za-z]{3}$/.test(input.currency) ? input.currency.toUpperCase() : cur.currency,
  };
  if (next.expire_hours <= next.reminder_hours) return c.json({ error: 'expire_must_be_after_reminder' }, 400);
  let site = s.site_url;
  if (input.site_url !== undefined) {
    try {
      site = input.site_url ? new URL(input.site_url).origin : '';
    } catch {
      return c.json({ error: 'invalid_site_url' }, 400);
    }
  }
  const name = input.name?.trim() || s.name;
  await c.env.DB.prepare('UPDATE stores SET settings = ?, site_url = ?, name = ? WHERE id = ?')
    .bind(JSON.stringify(next), site, name, s.id)
    .run();
  return c.json({ settings: next, site_url: site, name });
});

dashboard.get('/stats', async (c) => {
  const s = c.get('store');
  const days = Math.min(365, Math.max(1, Number(c.req.query('days') ?? 30)));
  const since = now() - days * 86400_000;
  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total,
       SUM(confirmed_at IS NOT NULL OR status IN ('confirmed','delivered')) AS confirmed,
       SUM(status = 'pending') AS pending,
       SUM(status IN ('cancelled','expired')) AS cancelled,
       SUM(status = 'blocked') AS blocked,
       SUM(status = 'refused') AS refused,
       SUM(status = 'refused' AND confirmed_at IS NULL) AS refused_unconfirmed,
       SUM(status = 'delivered') AS delivered,
       SUM(risk_level = 'high') AS high_risk,
       SUM(CASE WHEN status IN ('cancelled','expired','blocked') THEN total_cents ELSE 0 END) AS stopped_value_cents
     FROM orders WHERE store_id = ? AND created_at >= ?`,
  )
    .bind(s.id, since)
    .first<Record<string, number | null>>();
  const n = (k: string) => Number(row?.[k] ?? 0);
  // Refused orders that the buyer had confirmed are already in 'confirmed'.
  const decided = n('confirmed') + n('cancelled') + n('refused_unconfirmed');
  const daily = await c.env.DB.prepare(
    `SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day, COUNT(*) AS orders,
       SUM(confirmed_at IS NOT NULL OR status IN ('confirmed','delivered')) AS confirmed, SUM(status IN ('cancelled','expired','blocked')) AS stopped
     FROM orders WHERE store_id = ? AND created_at >= ? GROUP BY day ORDER BY day`,
  )
    .bind(s.id, since)
    .all();
  const settings = storeSettings(s);
  const stopped = n('cancelled') + n('blocked');
  return c.json({
    days,
    total: n('total'), confirmed: n('confirmed'), pending: n('pending'), cancelled: n('cancelled'), blocked: n('blocked'),
    refused: n('refused'), delivered: n('delivered'), high_risk: n('high_risk'),
    confirmation_rate: decided ? Math.round((n('confirmed') / decided) * 1000) / 10 : null,
    stopped_orders: stopped,
    stopped_value: n('stopped_value_cents') / 100,
    estimated_saved: settings.return_cost > 0 ? stopped * settings.return_cost : null,
    currency: settings.currency,
    daily: daily.results,
  });
});

dashboard.get('/orders', async (c) => {
  const s = c.get('store');
  const status = c.req.query('status');
  const risk = c.req.query('risk');
  const q = (c.req.query('q') ?? '').trim();
  const page = Math.max(1, Number(c.req.query('page') ?? 1));
  const per = 25;
  const where = ['store_id = ?'];
  const args: unknown[] = [s.id];
  if (status) { where.push('status = ?'); args.push(status); }
  if (risk) { where.push('risk_level = ?'); args.push(risk); }
  if (q) { where.push('(wc_order_id = ? OR code = ? OR phone_last4 = ?)'); args.push(q, q.toUpperCase(), q.slice(-4)); }
  const rows = await c.env.DB.prepare(
    `SELECT code, wc_order_id, status, phone_last4, total_cents, currency, risk_score, risk_level, risk_reasons,
       confirm_method, created_at, confirmed_at, expires_at
     FROM orders WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(...args, per + 1, (page - 1) * per)
    .all<Record<string, unknown>>();
  const list = rows.results.slice(0, per).map((r) => ({ ...r, risk_reasons: JSON.parse(String(r.risk_reasons)), total: Number(r.total_cents) / 100 }));
  return c.json({ orders: list, page, has_more: rows.results.length > per });
});

dashboard.post('/orders/:code/status', async (c) => {
  const s = c.get('store');
  const order = await getOrderByCode(c.env, c.req.param('code'));
  if (!order || order.store_id !== s.id) return c.json({ error: 'not_found' }, 404);
  const { status } = await c.req.json<{ status: string }>();
  if (!['confirmed', 'cancelled'].includes(status)) return c.json({ error: 'invalid_status' }, 400);
  const updated = await setOrderStatus(c.env, order, status, { method: 'dashboard', notify: true, source: 'dashboard' });
  return c.json({ code: updated.code, status: updated.status });
});

// ---- Blocklist ----
dashboard.get('/blocklist', async (c) => {
  const rows = await c.env.DB.prepare('SELECT id, kind, label, note, created_at FROM blocklist WHERE store_id = ? ORDER BY created_at DESC')
    .bind(c.get('store').id)
    .all();
  return c.json({ entries: rows.results });
});

function mask(kind: string, v: string) {
  if (kind === 'email') {
    const [u, d] = v.split('@');
    return `${u.slice(0, 2)}***@${d ?? ''}`;
  }
  if (kind === 'phone') return `***${v.slice(-4)}`;
  return v.replace(/\.\d+$/, '.*');
}

dashboard.post('/blocklist', async (c) => {
  const s = c.get('store');
  const { kind, value, note } = await c.req.json<{ kind: string; value: string; note?: string }>();
  if (!['phone', 'email', 'ip'].includes(kind) || !value?.trim()) return c.json({ error: 'kind_and_value_required' }, 400);
  let v = value.trim();
  if (kind === 'phone') {
    const p = normalizePhone(v, storeSettings(s).default_country);
    if (!p.e164) return c.json({ error: 'invalid_phone' }, 400);
    v = p.e164;
  }
  if (kind === 'email') v = v.toLowerCase();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO blocklist (id, store_id, kind, value_hash, label, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, s.id, kind, await piiHash(c.env.APP_SECRET, kind, v), mask(kind, v), (note ?? '').slice(0, 200), now())
    .run();
  return c.json({ id, kind, label: mask(kind, v) }, 201);
});

dashboard.delete('/blocklist/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM blocklist WHERE id = ? AND store_id = ?').bind(c.req.param('id'), c.get('store').id).run();
  return c.json({ ok: true });
});

export { HttpError };
