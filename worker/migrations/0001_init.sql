-- CODSure initial schema
CREATE TABLE stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  site_url TEXT NOT NULL DEFAULT '',
  api_key TEXT NOT NULL UNIQUE,
  api_secret_enc TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'free',
  plan_status TEXT NOT NULL DEFAULT 'active',
  billing_customer_id TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  wc_order_id TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | cancelled | expired | delivered | refused | allowed
  phone_hash TEXT,
  phone_last4 TEXT,
  email_hash TEXT,
  ip_hash TEXT,
  address_hash TEXT,
  total_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_level TEXT NOT NULL DEFAULT 'low',
  risk_reasons TEXT NOT NULL DEFAULT '[]',
  confirm_method TEXT,
  callback_url TEXT,
  callback_pending TEXT, -- action waiting to be delivered to the store, if a callback failed
  callback_attempts INTEGER NOT NULL DEFAULT 0,
  reminder_sent_at INTEGER,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  expires_at INTEGER NOT NULL,
  remind_at INTEGER NOT NULL,
  UNIQUE (store_id, wc_order_id)
);
CREATE INDEX idx_orders_store_created ON orders(store_id, created_at);
CREATE INDEX idx_orders_store_phone ON orders(store_id, phone_hash);
CREATE INDEX idx_orders_store_ip ON orders(store_id, ip_hash, created_at);
CREATE INDEX idx_orders_pending ON orders(status, remind_at, expires_at);
CREATE INDEX idx_orders_callback ON orders(callback_pending);

CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id TEXT NOT NULL,
  order_id TEXT,
  type TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_events_store ON events(store_id, created_at);

CREATE TABLE blocklist (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  kind TEXT NOT NULL, -- phone | email | ip
  value_hash TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '', -- masked value for display
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE (store_id, kind, value_hash)
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE nonces (
  key TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
