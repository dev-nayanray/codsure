// Runs every 10 minutes: reminders, auto-cancel of unconfirmed orders, callback retries, cleanup.
import { logEvent, now } from './db';
import { notifyStore, setOrderStatus } from './orders';
import type { Env, OrderRow } from './types';

const BATCH = 200;
const MAX_CALLBACK_ATTEMPTS = 8;

export async function runCron(env: Env, t = now()) {
  const stats = { reminded: 0, expired: 0, retried: 0 };

  const remind = await env.DB.prepare(
    `SELECT * FROM orders WHERE status = 'pending' AND reminder_sent_at IS NULL AND remind_at <= ? AND expires_at > ? LIMIT ?`,
  ).bind(t, t, BATCH).all<OrderRow>();
  for (const o of remind.results) {
    await env.DB.prepare('UPDATE orders SET reminder_sent_at = ? WHERE id = ?').bind(t, o.id).run();
    await notifyStore(env, o, 'remind');
    stats.reminded++;
  }

  const expire = await env.DB.prepare(`SELECT * FROM orders WHERE status = 'pending' AND expires_at <= ? LIMIT ?`)
    .bind(t, BATCH).all<OrderRow>();
  for (const o of expire.results) {
    await setOrderStatus(env, o, 'expired', { notify: true, source: 'cron' });
    stats.expired++;
  }

  const retry = await env.DB.prepare(
    `SELECT * FROM orders WHERE callback_pending IS NOT NULL AND callback_attempts < ? LIMIT ?`,
  ).bind(MAX_CALLBACK_ATTEMPTS, BATCH).all<OrderRow>();
  for (const o of retry.results) {
    // Only retry what still matches the order's state.
    const event = o.callback_pending!;
    const still = event === 'remind' ? o.status === 'pending' : o.status === event;
    if (still) {
      await notifyStore(env, o, event);
      stats.retried++;
    } else {
      await env.DB.prepare('UPDATE orders SET callback_pending = NULL WHERE id = ?').bind(o.id).run();
    }
    if (o.callback_attempts + 1 >= MAX_CALLBACK_ATTEMPTS) {
      await logEvent(env, o.store_id, o.id, 'callback_gave_up', { event });
    }
  }

  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t).run();
  await env.DB.prepare('DELETE FROM nonces WHERE expires_at < ?').bind(t).run();
  return stats;
}
