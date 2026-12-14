import { env } from 'cloudflare:test';
import { app } from '../src/index';
import { signRequest } from '../src/lib/crypto';
import type { Env } from '../src/types';

export const testEnv = env as unknown as Env;

export async function signup(name = 'Demo Shop', email = `s${crypto.randomUUID().slice(0, 8)}@example.com`) {
  const res = await app.request(
    '/api/signup',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password: 'correct horse battery', site_url: 'https://shop.example.com' }),
    },
    testEnv,
  );
  const data = (await res.json()) as { id: string; api_key: string; api_secret: string };
  const cookie = res.headers.get('set-cookie')!.split(';')[0];
  return { ...data, cookie, email };
}

export async function signed(
  cred: { api_key: string; api_secret: string },
  method: string,
  path: string,
  body?: unknown,
  opts: { ts?: number; tamper?: boolean; base?: string; env?: Env } = {},
) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID().replace(/-/g, '');
  let sig = await signRequest(cred.api_secret, ts, nonce, method, path, raw);
  if (opts.tamper) sig = sig.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'));
  return app.request(
    (opts.base ?? '') + path,
    {
      method,
      headers: {
        'content-type': 'application/json',
        'x-codsure-key': cred.api_key,
        'x-codsure-timestamp': ts,
        'x-codsure-nonce': nonce,
        'x-codsure-signature': sig,
      },
      body: method === 'GET' ? undefined : raw,
    },
    opts.env ?? testEnv,
  );
}

export function dash(cookie: string, method: string, path: string, body?: unknown) {
  return app.request(
    path,
    {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    testEnv,
  );
}

export const sampleOrder = (over: Record<string, unknown> = {}) => ({
  wc_order_id: String(Math.floor(Math.random() * 1e9)),
  order_number: '1001',
  total: '1250.00',
  currency: 'BDT',
  phone: '01712849375',
  email: 'buyer@example.com',
  ip: '103.1.2.3',
  address: { address_1: 'House 12, Road 5, Dhanmondi', city: 'Dhaka', postcode: '1209', country: 'BD' },
  callback_url: 'https://shop.example.com/wp-json/codsure/v1/callback',
  ...over,
});
