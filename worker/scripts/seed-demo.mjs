// Fills a local CODSure (wrangler dev) with a demo store and sample orders.
// Usage: node scripts/seed-demo.mjs [http://127.0.0.1:8787]
import { createHmac, randomBytes } from 'node:crypto';

const API = process.argv[2] ?? 'http://127.0.0.1:8787';
const email = `demo+${Date.now()}@example.com`;
const password = 'demo-password-123';

const res = await fetch(`${API}/api/signup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'Dhaka Demo Shop', email, password, site_url: 'https://demo-shop.example.com' }),
});
const cred = await res.json();
const cookie = res.headers.get('set-cookie').split(';')[0];
await fetch(`${API}/api/settings`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify({ whatsapp_number: '8801811000111', return_cost: 150, currency: 'BDT' }),
});

async function signed(method, path, body) {
  const raw = body ? JSON.stringify(body) : '';
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(12).toString('hex');
  const sig = createHmac('sha256', cred.api_secret).update(`${ts}.${nonce}.${method}.${path}.${raw}`).digest('hex');
  const r = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-codsure-key': cred.api_key, 'x-codsure-timestamp': ts, 'x-codsure-nonce': nonce, 'x-codsure-signature': sig },
    body: method === 'GET' ? undefined : raw,
  });
  return r.json();
}

const phones = ['01712849375', '01812345970', '01912338471', '01511223847', '01611928374', '01311111111', '01712849375'];
const addresses = ['House 12, Road 5, Dhanmondi', 'Flat 3B, Lake Road, Gulshan 1', 'asdf', 'Sector 7, Uttara, Road 14', 'Mirpur 10, Block C, House 44'];
let n = 1000;
for (let i = 0; i < 24; i++) {
  const phone = phones[i % phones.length];
  const r = await signed('POST', '/v1/orders', {
    wc_order_id: String(++n), order_number: String(n), total: (500 + ((i * 373) % 4000)).toFixed(2), currency: 'BDT', phone,
    email: `buyer${i}@example.com`, ip: `103.4.5.${i % 5}`, address: { address_1: addresses[i % addresses.length], city: 'Dhaka', country: 'BD' },
  });
  const pick = i % 6;
  if (pick === 0 || pick === 3) await signed('POST', `/v1/orders/${r.code}/status`, { status: 'confirmed', method: 'staff' });
  if (pick === 1) await signed('POST', `/v1/orders/${r.code}/status`, { status: 'delivered' });
  if (pick === 2) await signed('POST', `/v1/orders/${r.code}/status`, { status: 'cancelled' });
  if (pick === 4) await signed('POST', `/v1/orders/${r.code}/status`, { status: 'refused' });
}
console.log(`Demo store ready. Sign in at ${API} with ${email} / ${password}`);
