import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import { runCron } from '../src/cron';
import { signRequest } from '../src/lib/crypto';
import { dash, sampleOrder, signed, signup, testEnv } from './helpers';

type Calls = { url: string; body: any; headers: Record<string, string> }[];
let calls: Calls;

beforeEach(() => {
  calls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: any) => {
    calls.push({ url: String(input), body: JSON.parse(init?.body ?? '{}'), headers: init?.headers ?? {} });
    return new Response('{"ok":true}', { status: 200 });
  });
});
afterEach(() => vi.restoreAllMocks());

describe('plugin API auth', () => {
  it('rejects missing, wrong, stale and replayed signatures', async () => {
    const s = await signup();
    expect((await app.request('/v1/store', {}, testEnv)).status).toBe(401);
    expect((await signed(s, 'GET', '/v1/store', undefined, { tamper: true })).status).toBe(401);
    expect((await signed(s, 'GET', '/v1/store', undefined, { ts: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(401);
    const ok = await signed(s, 'GET', '/v1/store');
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ plan: 'free', settings: { default_country: 'BD' } });

    // Replay the exact same signed POST
    const body = JSON.stringify(sampleOrder());
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = 'fixednonce123';
    const sig = await signRequest(s.api_secret, ts, nonce, 'POST', '/v1/orders', body);
    const req = () =>
      app.request('/v1/orders', {
        method: 'POST',
        headers: { 'x-codsure-key': s.api_key, 'x-codsure-timestamp': ts, 'x-codsure-nonce': nonce, 'x-codsure-signature': sig },
        body,
      }, testEnv);
    expect((await req()).status).toBe(200);
    expect((await req()).status).toBe(401);
  });
});

describe('COD confirmation flow', () => {
  it('holds an order, buyer confirms by link, store gets a signed callback', async () => {
    const s = await signup();
    await dash(s.cookie, 'PUT', '/api/settings', { whatsapp_number: '+880 1811-000111' });
    const order = sampleOrder();
    const res = await signed(s, 'POST', '/v1/orders', order);
    const r = (await res.json()) as any;
    expect(r).toMatchObject({ action: 'hold', status: 'pending', risk_level: 'low' });
    expect(r.confirm_url).toMatch(/^https:\/\/codsure\.test\/c\/[A-Z0-9]{8}\.[0-9a-f]{24}$/);
    expect(r.whatsapp_url).toContain('https://wa.me/8801811000111?text=');

    // Idempotent retry returns the same code
    const again = (await (await signed(s, 'POST', '/v1/orders', order)).json()) as any;
    expect(again.code).toBe(r.code);

    const path = new URL(r.confirm_url).pathname;
    const page = await app.request(path, {}, testEnv);
    expect(await page.text()).toContain('Yes, confirm my order');

    // A forged token is refused
    expect((await app.request(path.replace(/.$/, (c) => (c === '0' ? '1' : '0')), {}, testEnv)).status).toBe(404);

    const confirm = await app.request(`${path}/confirm`, { method: 'POST' }, testEnv);
    expect(confirm.status).toBe(303);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(order.callback_url);
    expect(calls[0].body).toMatchObject({ event: 'confirmed', wc_order_id: order.wc_order_id, method: 'link' });
    const expected = await signRequest(s.api_secret, calls[0].headers['x-codsure-timestamp'], calls[0].headers['x-codsure-nonce'], 'POST', '/codsure/v1/callback', JSON.stringify(calls[0].body));
    expect(calls[0].headers['x-codsure-signature']).toBe(expected);

    const status = (await (await signed(s, 'GET', `/v1/orders/${r.code}`)).json()) as any;
    expect(status).toMatchObject({ status: 'confirmed', confirm_method: 'link', action: 'allow' });
    expect(await (await app.request(path, {}, testEnv)).text()).toContain('your order is confirmed');
  });

  it('remembers refused parcels and raises the next order\'s score', async () => {
    const s = await signup();
    const first = (await (await signed(s, 'POST', '/v1/orders', sampleOrder())).json()) as any;
    const st = await signed(s, 'POST', `/v1/orders/${first.code}/status`, { status: 'refused' });
    expect(st.status).toBe(200);
    const second = (await (await signed(s, 'POST', '/v1/orders', sampleOrder({ phone: '+8801712849375' }))).json()) as any;
    expect(second.risk_reasons).toContain('refused_before:1');
    expect(second.risk_score).toBeGreaterThanOrEqual(25);
    // Same phone, different store: no history leaks across stores
    const other = await signup('Other');
    const third = (await (await signed(other, 'POST', '/v1/orders', sampleOrder())).json()) as any;
    expect(third.risk_reasons).not.toContain('refused_before:1');
  });

  it('blocks blocklisted buyers and hides COD at checkout', async () => {
    const s = await signup();
    const add = await dash(s.cookie, 'POST', '/api/blocklist', { kind: 'phone', value: '01712849375', note: 'refused 3 times' });
    expect(await add.json()).toMatchObject({ kind: 'phone', label: '***9375' });
    const r = (await (await signed(s, 'POST', '/v1/orders', sampleOrder())).json()) as any;
    expect(r).toMatchObject({ action: 'block', status: 'blocked', risk_score: 100 });
    const pre = (await (await signed(s, 'POST', '/v1/precheck', { phone: '+8801712849375' })).json()) as any;
    expect(pre.hide_cod).toBe(true);
    const clean = (await (await signed(s, 'POST', '/v1/precheck', { phone: '01812849375' })).json()) as any;
    expect(clean.hide_cod).toBe(false);
  });

  it('reminds, then auto-cancels unconfirmed orders and retries failed callbacks', async () => {
    const s = await signup();
    const r = (await (await signed(s, 'POST', '/v1/orders', sampleOrder())).json()) as any;
    const t0 = Date.now();
    await runCron(testEnv, t0 + 2.5 * 3600_000);
    expect(calls.filter((c) => c.body.code === r.code).map((c) => c.body.event)).toEqual(['remind']);

    // Store is down when the order expires
    vi.mocked(fetch).mockImplementation(async (input: any, init?: any) => {
      calls.push({ url: String(input), body: JSON.parse(init?.body ?? '{}'), headers: init?.headers ?? {} });
      return new Response('down', { status: 503 });
    });
    const stats = await runCron(testEnv, t0 + 25 * 3600_000);
    expect(stats.expired).toBeGreaterThanOrEqual(1);
    const st = (await (await signed(s, 'GET', `/v1/orders/${r.code}`)).json()) as any;
    expect(st.status).toBe('expired');

    vi.mocked(fetch).mockImplementation(async (input: any, init?: any) => {
      calls.push({ url: String(input), body: JSON.parse(init?.body ?? '{}'), headers: init?.headers ?? {} });
      return new Response('ok', { status: 200 });
    });
    calls = [];
    await runCron(testEnv, t0 + 25.2 * 3600_000);
    expect(calls.filter((c) => c.body.code === r.code).map((c) => c.body.event)).toEqual(['expired']);
    calls = [];
    await runCron(testEnv, t0 + 25.4 * 3600_000);
    expect(calls.filter((c) => c.body.code === r.code)).toHaveLength(0);
  });

  it('fails open when the monthly plan limit is reached', async () => {
    const s = await signup();
    await testEnv.DB.prepare("UPDATE stores SET plan = 'free' WHERE id = ?").bind(s.id).run();
    for (let i = 0; i < 50; i++) {
      await testEnv.DB.prepare(
        `INSERT INTO orders (id, store_id, wc_order_id, code, created_at, expires_at, remind_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed')`,
      ).bind(crypto.randomUUID(), s.id, `seed${i}`, `SEED${i}${s.id.slice(0, 4)}`, Date.now(), Date.now(), Date.now()).run();
    }
    const r = (await (await signed(s, 'POST', '/v1/orders', sampleOrder())).json()) as any;
    expect(r).toMatchObject({ action: 'allow', limit_reached: true });
  });
});

describe('dashboard API', () => {
  it('signs in, shows stats and orders, rotates keys, applies billing webhooks', async () => {
    const s = await signup('Stats Shop');
    expect((await dash('', 'GET', '/api/me')).status).toBe(401);
    expect((await app.request('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: s.email, password: 'nope' }) }, testEnv)).status).toBe(401);
    await dash(s.cookie, 'PUT', '/api/settings', { return_cost: 120, currency: 'BDT' });
    const a = (await (await signed(s, 'POST', '/v1/orders', sampleOrder())).json()) as any;
    const b = (await (await signed(s, 'POST', '/v1/orders', sampleOrder({ phone: '01912849371' }))).json()) as any;
    await dash(s.cookie, 'POST', `/api/orders/${a.code}/status`, { status: 'confirmed' });
    await dash(s.cookie, 'POST', `/api/orders/${b.code}/status`, { status: 'cancelled' });
    const stats = (await (await dash(s.cookie, 'GET', '/api/stats?days=30')).json()) as any;
    expect(stats).toMatchObject({ total: 2, confirmed: 1, cancelled: 1, confirmation_rate: 50, estimated_saved: 120 });
    const list = (await (await dash(s.cookie, 'GET', '/api/orders')).json()) as any;
    expect(list.orders).toHaveLength(2);
    expect(list.orders[0]).not.toHaveProperty('phone_hash');

    const rot = (await (await dash(s.cookie, 'POST', '/api/keys/rotate', {})).json()) as any;
    expect((await signed(s, 'GET', '/v1/store')).status).toBe(401);
    expect((await signed(rot, 'GET', '/v1/store')).status).toBe(200);

    // Form posts without JSON are refused (CSRF guard)
    expect((await app.request('/api/logout', { method: 'POST', headers: { cookie: s.cookie } }, testEnv)).status).toBe(415);

    const raw = JSON.stringify({ event_type: 'subscription.activated', data: { status: 'active', customer_id: 'ctm_1', custom_data: { store_id: s.id }, items: [{ price: { id: 'pri_growth' } }] } });
    const ts = String(Math.floor(Date.now() / 1000));
    const { hmacHex } = await import('../src/lib/crypto');
    const h1 = await hmacHex('test-billing-secret', `${ts}:${raw}`);
    const wh = await app.request('/webhooks/billing/paddle', { method: 'POST', headers: { 'paddle-signature': `ts=${ts};h1=${h1}` }, body: raw }, testEnv);
    expect(wh.status).toBe(200);
    const me = (await (await dash(s.cookie, 'GET', '/api/me')).json()) as any;
    expect(me).toMatchObject({ plan: 'growth', usage: { orders_this_month: 2, limit: 5000 } });
  });
});

describe('service address', () => {
  it('uses the address the request came in on when APP_URL is empty', async () => {
    const cred = await signup();
    const env = { ...testEnv, APP_URL: '' };
    const res = await signed(cred, 'POST', '/v1/orders', sampleOrder({ wc_order_id: 'addr-1' }), {
      base: 'https://codsure.demo.workers.dev',
      env,
    });
    expect(res.status).toBe(200);
    const r = (await res.json()) as { confirm_url: string };
    expect(r.confirm_url.startsWith('https://codsure.demo.workers.dev/c/')).toBe(true);
    expect(testEnv.APP_URL).toBe('https://codsure.test');
  });
});
