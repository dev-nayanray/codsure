import { describe, expect, it } from 'vitest';
import { addressQuality } from '../src/lib/address';
import { decrypt, encrypt, hashPassword, verifyPassword } from '../src/lib/crypto';
import { looksFakePhone, normalizePhone } from '../src/lib/phone';
import { scoreOrder, type RiskInput } from '../src/lib/risk';
import { canTransition, sanitizeCallbackUrl } from '../src/orders';
import { verifyPaddleSignature } from '../src/routes/billing';
import { hmacHex } from '../src/lib/crypto';

const base: RiskInput = {
  phoneValid: true,
  phoneLooksFake: false,
  blocklisted: { phone: false, email: false, ip: false },
  history: { refused: 0, cancelled: 0, delivered: 0, samePhoneLast24h: 0, sameIpLastHour: 0 },
  addressJunk: 0,
  addressReasons: [],
  disposableEmail: false,
  totalCents: 100000,
  storeAvgCents: null,
};

describe('phone', () => {
  it('normalises Bangladeshi numbers in common formats', () => {
    for (const raw of ['01712345678', '+8801712345678', '8801712345678', '017-1234-5678', '008801712345678']) {
      expect(normalizePhone(raw, 'BD')).toMatchObject({ e164: '+8801712345678', valid: true });
    }
  });
  it('flags bad and fake numbers', () => {
    expect(normalizePhone('01212345678', 'BD').valid).toBe(false);
    expect(normalizePhone('abc', 'BD').e164).toBeNull();
    expect(looksFakePhone('+8801711111111')).toBe(true);
    expect(looksFakePhone('+8801712849375')).toBe(false);
    expect(looksFakePhone('+8801712345678')).toBe(true);
  });
});

describe('address', () => {
  it('passes a normal address and flags junk', () => {
    expect(addressQuality({ address_1: 'House 12, Road 5, Dhanmondi', city: 'Dhaka' }).junk).toBe(0);
    const bad = addressQuality({ address_1: 'asdfgh', city: '' });
    expect(bad.junk).toBeGreaterThan(0.5);
    expect(bad.reasons).toContain('address_too_short');
  });
});

describe('risk score', () => {
  it('new customer with clean data is low risk', () => {
    const r = scoreOrder(base);
    expect(r.level).toBe('low');
    expect(r.reasons).toContain('new_customer');
  });
  it('blocklist always gives 100', () => {
    const r = scoreOrder({ ...base, blocklisted: { phone: true, email: false, ip: false } });
    expect(r).toMatchObject({ score: 100, blocked: true });
  });
  it('earlier refusals and a junk address make it high risk', () => {
    const r = scoreOrder({ ...base, history: { ...base.history, refused: 2 }, addressJunk: 0.8, addressReasons: ['address_too_short'] });
    expect(r.level).toBe('high');
  });
  it('delivered history lowers the score', () => {
    const r = scoreOrder({ ...base, phoneValid: false, history: { ...base.history, delivered: 3 } });
    expect(r.score).toBe(0);
  });
});

describe('crypto', () => {
  it('round-trips encryption and passwords', async () => {
    const key = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
    expect(await decrypt(key, await encrypt(key, 'secret'))).toBe('secret');
    const h = await hashPassword('hunter2hunter2');
    expect(await verifyPassword('hunter2hunter2', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
  });
  it('verifies Paddle-style webhook signatures', async () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const h1 = await hmacHex('s', `${ts}:{"a":1}`);
    expect(await verifyPaddleSignature('s', `ts=${ts};h1=${h1}`, '{"a":1}')).toBe(true);
    expect(await verifyPaddleSignature('s', `ts=${ts};h1=${h1}`, '{"a":2}')).toBe(false);
  });
});

describe('orders', () => {
  it('only allows sensible status changes', () => {
    expect(canTransition('pending', 'confirmed')).toBe(true);
    expect(canTransition('delivered', 'pending')).toBe(false);
  });
  it('keeps callbacks on the store domain', () => {
    expect(sanitizeCallbackUrl('https://shop.example.com/wp-json/x', 'https://shop.example.com')).not.toBeNull();
    expect(sanitizeCallbackUrl('https://evil.example.net/x', 'https://shop.example.com')).toBeNull();
    expect(sanitizeCallbackUrl('file:///etc/passwd', '')).toBeNull();
  });
});
