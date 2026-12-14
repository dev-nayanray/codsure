// Public pages the buyer opens from the thank-you page or email to confirm or cancel a COD order.
import { Hono } from 'hono';
import { getOrderByCode, getStore } from '../db';
import { codeFromToken, setOrderStatus, whatsappUrl } from '../orders';
import { storeSettings, type Env } from '../types';

export const buyer = new Hono<{ Bindings: Env }>();

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

function page(title: string, inner: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
body{font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f6f7f9;color:#1d2433;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}
.card{background:#fff;max-width:420px;width:calc(100% - 32px);padding:28px;border-radius:14px;box-shadow:0 2px 16px rgba(0,0,0,.06)}
h1{font-size:20px;margin:0 0 8px}p{margin:0 0 16px;color:#4b5565}
.btn{display:block;width:100%;box-sizing:border-box;text-align:center;padding:13px;border-radius:10px;border:0;font-size:16px;font-weight:600;cursor:pointer;text-decoration:none;margin-top:10px}
.ok{background:#16a34a;color:#fff}.wa{background:#25d366;color:#fff}.no{background:#fff;color:#b42318;border:1px solid #f1c4c0}
.muted{font-size:13px;color:#8a93a3;margin-top:18px}
</style></head><body><main class="card">${inner}</main></body></html>`;
}

buyer.get('/:token', async (c) => {
  const code = await codeFromToken(c.env, c.req.param('token'));
  const order = code ? await getOrderByCode(c.env, code) : null;
  if (!order) return c.html(page('Link not valid', '<h1>This link is not valid</h1><p>Please contact the store.</p>'), 404);
  const store = await getStore(c.env, order.store_id);
  const storeName = esc(store?.name ?? 'the store');
  const amount = `${(order.total_cents / 100).toFixed(2)} ${esc(order.currency)}`;

  if (order.status === 'confirmed' || order.status === 'allowed') {
    return c.html(page('Order confirmed', `<h1>Thank you, your order is confirmed</h1><p>${storeName} will now prepare it for delivery. Please keep ${amount} ready in cash.</p>`));
  }
  if (order.status !== 'pending') {
    return c.html(page('Order closed', `<h1>This order can't be confirmed any more</h1><p>It was ${esc(order.status)}. Please contact ${storeName} if you still want it.</p>`));
  }
  const s = store ? storeSettings(store) : null;
  const wa = s?.whatsapp_number ? whatsappUrl(s.whatsapp_number, order.wc_order_id, order.code) : null;
  const token = esc(c.req.param('token'));
  return c.html(
    page(
      'Confirm your order',
      `<h1>Please confirm your cash on delivery order</h1>
<p>Order <strong>#${esc(order.wc_order_id)}</strong> from ${storeName}, ${amount} to pay on delivery.</p>
<form method="post" action="/c/${token}/confirm"><button class="btn ok" type="submit">Yes, confirm my order</button></form>
${wa ? `<a class="btn wa" href="${esc(wa)}" rel="noopener">Confirm on WhatsApp</a>` : ''}
<form method="post" action="/c/${token}/cancel"><button class="btn no" type="submit">Cancel this order</button></form>
<p class="muted">Confirming helps ${storeName} ship your parcel faster.</p>`,
    ),
  );
});

async function act(c: any, to: 'confirmed' | 'cancelled') {
  const code = await codeFromToken(c.env, c.req.param('token'));
  const order = code ? await getOrderByCode(c.env, code) : null;
  if (!order) return c.html(page('Link not valid', '<h1>This link is not valid</h1>'), 404);
  if (order.status === 'pending') {
    await setOrderStatus(c.env, order, to, { method: 'link', notify: true, source: 'buyer' });
  }
  return c.redirect(`/c/${c.req.param('token')}${to === 'cancelled' ? '?cancelled=1' : ''}`, 303);
}

buyer.post('/:token/confirm', (c) => act(c, 'confirmed'));
buyer.post('/:token/cancel', (c) => act(c, 'cancelled'));
