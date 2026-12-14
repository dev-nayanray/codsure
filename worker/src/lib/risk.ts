// Fraud risk scoring for one COD order. Pure function: the caller gathers the history.

export interface RiskInput {
  phoneValid: boolean;
  phoneLooksFake: boolean;
  blocklisted: { phone: boolean; email: boolean; ip: boolean };
  history: {
    refused: number; // this phone's earlier orders that were refused at the door
    cancelled: number; // earlier orders cancelled or never confirmed
    delivered: number; // earlier orders delivered and paid
    samePhoneLast24h: number; // other orders from this phone in the last 24 hours
    sameIpLastHour: number; // other orders from this IP in the last hour
  };
  addressJunk: number; // 0..1
  addressReasons: string[];
  disposableEmail: boolean;
  totalCents: number;
  storeAvgCents: number | null;
}

export interface RiskResult {
  score: number; // 0..100
  level: 'low' | 'medium' | 'high';
  reasons: string[];
  blocked: boolean;
}

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', '10minutemail.com', 'guerrillamail.com', 'tempmail.com', 'temp-mail.org',
  'yopmail.com', 'trashmail.com', 'getnada.com', 'sharklasers.com', 'dispostable.com',
]);

export function isDisposableEmail(email?: string | null): boolean {
  if (!email) return false;
  const domain = email.split('@')[1]?.toLowerCase().trim();
  return !!domain && DISPOSABLE_DOMAINS.has(domain);
}

export function levelFor(score: number): RiskResult['level'] {
  if (score >= 60) return 'high';
  if (score >= 30) return 'medium';
  return 'low';
}

export function scoreOrder(i: RiskInput): RiskResult {
  const reasons: string[] = [];
  if (i.blocklisted.phone || i.blocklisted.email || i.blocklisted.ip) {
    if (i.blocklisted.phone) reasons.push('blocklisted_phone');
    if (i.blocklisted.email) reasons.push('blocklisted_email');
    if (i.blocklisted.ip) reasons.push('blocklisted_ip');
    return { score: 100, level: 'high', reasons, blocked: true };
  }

  let score = 0;
  const add = (pts: number, reason: string) => {
    score += pts;
    reasons.push(reason);
  };

  if (!i.phoneValid) add(30, 'phone_invalid');
  else if (i.phoneLooksFake) add(25, 'phone_looks_fake');

  if (i.history.refused > 0) add(Math.min(50, 25 * i.history.refused), `refused_before:${i.history.refused}`);
  if (i.history.cancelled > 0) add(Math.min(20, 10 * i.history.cancelled), `cancelled_before:${i.history.cancelled}`);
  if (i.history.samePhoneLast24h > 0) add(Math.min(30, 15 * i.history.samePhoneLast24h), `repeat_orders_24h:${i.history.samePhoneLast24h}`);
  if (i.history.sameIpLastHour >= 2) add(15, `same_ip_orders_1h:${i.history.sameIpLastHour}`);

  if (i.addressJunk > 0) {
    add(Math.round(25 * i.addressJunk), 'address_quality');
    reasons.push(...i.addressReasons);
  }
  if (i.disposableEmail) add(10, 'disposable_email');

  if (i.storeAvgCents && i.storeAvgCents > 0 && i.totalCents > 3 * i.storeAvgCents) {
    add(10, 'order_value_unusually_high');
  }

  if (i.history.delivered > 0 && i.history.refused === 0) {
    const credit = Math.min(30, 10 * i.history.delivered);
    score -= credit;
    reasons.push(`good_history:${i.history.delivered}`);
  } else if (i.history.delivered === 0 && i.history.refused === 0 && i.history.cancelled === 0) {
    add(5, 'new_customer');
  }

  score = Math.max(0, Math.min(100, score));
  return { score, level: levelFor(score), reasons, blocked: false };
}
