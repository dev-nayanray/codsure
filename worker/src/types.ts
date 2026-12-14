export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  APP_URL: string;
  APP_SECRET: string;
  ENCRYPTION_KEY: string;
  BILLING_WEBHOOK_SECRET?: string;
  PADDLE_PRICE_STARTER?: string;
  PADDLE_PRICE_GROWTH?: string;
  PADDLE_PRICE_PRO?: string;
}

export interface StoreSettings {
  default_country: string; // ISO code used when a phone has no country code
  whatsapp_number: string; // store's WhatsApp number in international format, digits only
  reminder_hours: number; // send a reminder this long after the order if still unconfirmed
  expire_hours: number; // auto-cancel (and restock) after this long
  block_threshold: number; // score at or above this: cancel the order straight away (0 = never)
  auto_allow_below: number; // score below this: skip confirmation (0 = always ask)
  hide_cod_threshold: number; // checkout: hide COD at or above this score (0 = never)
  return_cost: number; // what one refused parcel costs the store, for the "money saved" estimate
  currency: string;
}

export const DEFAULT_SETTINGS: StoreSettings = {
  default_country: 'BD',
  whatsapp_number: '',
  reminder_hours: 2,
  expire_hours: 24,
  block_threshold: 0,
  auto_allow_below: 0,
  hide_cod_threshold: 0,
  return_cost: 0,
  currency: 'BDT',
};

export interface StoreRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  site_url: string;
  api_key: string;
  api_secret_enc: string;
  plan: string;
  plan_status: string;
  billing_customer_id: string | null;
  settings: string;
  created_at: number;
}

export interface OrderRow {
  id: string;
  store_id: string;
  wc_order_id: string;
  code: string;
  status: string;
  phone_hash: string | null;
  phone_last4: string | null;
  email_hash: string | null;
  ip_hash: string | null;
  address_hash: string | null;
  total_cents: number;
  currency: string;
  risk_score: number;
  risk_level: string;
  risk_reasons: string;
  confirm_method: string | null;
  callback_url: string | null;
  callback_pending: string | null;
  callback_attempts: number;
  reminder_sent_at: number | null;
  created_at: number;
  confirmed_at: number | null;
  expires_at: number;
  remind_at: number;
}

export type Vars = { store: StoreRow; storeSecret: string; rawBody: string };

export function storeSettings(store: Pick<StoreRow, 'settings'>): StoreSettings {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(store.settings || '{}') as Partial<StoreSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
