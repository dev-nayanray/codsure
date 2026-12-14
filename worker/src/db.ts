import type { Env, OrderRow, StoreRow } from './types';

export const now = () => Date.now();

export async function getStoreByKey(env: Env, apiKey: string) {
  return env.DB.prepare('SELECT * FROM stores WHERE api_key = ?').bind(apiKey).first<StoreRow>();
}

export async function getStore(env: Env, id: string) {
  return env.DB.prepare('SELECT * FROM stores WHERE id = ?').bind(id).first<StoreRow>();
}

export async function getOrderByCode(env: Env, code: string) {
  return env.DB.prepare('SELECT * FROM orders WHERE code = ?').bind(code).first<OrderRow>();
}

export async function logEvent(env: Env, storeId: string, orderId: string | null, type: string, data: unknown = {}) {
  await env.DB.prepare('INSERT INTO events (store_id, order_id, type, data, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(storeId, orderId, type, JSON.stringify(data), now())
    .run();
}

export async function isBlocked(env: Env, storeId: string, kind: string, hash: string | null) {
  if (!hash) return false;
  const row = await env.DB.prepare('SELECT 1 AS x FROM blocklist WHERE store_id = ? AND kind = ? AND value_hash = ?')
    .bind(storeId, kind, hash)
    .first();
  return !!row;
}

export async function phoneHistory(env: Env, storeId: string, phoneHash: string | null, excludeOrderId?: string) {
  const empty = { refused: 0, cancelled: 0, delivered: 0, samePhoneLast24h: 0 };
  if (!phoneHash) return empty;
  const since = now() - 24 * 3600 * 1000;
  const row = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN status = 'refused' THEN 1 ELSE 0 END) AS refused,
       SUM(CASE WHEN status IN ('cancelled','expired','blocked') THEN 1 ELSE 0 END) AS cancelled,
       SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered,
       SUM(CASE WHEN created_at >= ? AND status NOT IN ('cancelled','expired','blocked') THEN 1 ELSE 0 END) AS recent
     FROM orders WHERE store_id = ? AND phone_hash = ? AND id != ?`,
  )
    .bind(since, storeId, phoneHash, excludeOrderId ?? '')
    .first<{ refused: number | null; cancelled: number | null; delivered: number | null; recent: number | null }>();
  return {
    refused: row?.refused ?? 0,
    cancelled: row?.cancelled ?? 0,
    delivered: row?.delivered ?? 0,
    samePhoneLast24h: row?.recent ?? 0,
  };
}

export async function ipOrdersLastHour(env: Env, storeId: string, ipHash: string | null) {
  if (!ipHash) return 0;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND ip_hash = ? AND created_at >= ?')
    .bind(storeId, ipHash, now() - 3600 * 1000)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function storeAverageCents(env: Env, storeId: string) {
  const row = await env.DB.prepare(
    `SELECT AVG(total_cents) AS avg, COUNT(*) AS n FROM (
       SELECT total_cents FROM orders WHERE store_id = ? ORDER BY created_at DESC LIMIT 200)`,
  )
    .bind(storeId)
    .first<{ avg: number | null; n: number }>();
  return row && row.n >= 10 ? row.avg : null; // too few orders to judge
}

export async function ordersThisMonth(env: Env, storeId: string, since: number) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE store_id = ? AND created_at >= ?')
    .bind(storeId, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Reject a replayed signed request. Returns false when the key was already used. */
export async function useNonce(env: Env, key: string, ttlMs: number) {
  const res = await env.DB.prepare('INSERT OR IGNORE INTO nonces (key, expires_at) VALUES (?, ?)').bind(key, now() + ttlMs).run();
  return (res.meta.changes ?? 0) > 0;
}
