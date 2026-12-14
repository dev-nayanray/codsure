// Phone normalisation without a heavy library. Good enough for scoring and matching;
// country rules can be added as stores in new markets sign up.

export interface PhoneResult {
  e164: string | null; // normalised number, or null if it can't be parsed
  valid: boolean; // passes the country's mobile number rules (when known)
  reason?: string;
}

const COUNTRY_RULES: Record<string, { cc: string; national: RegExp; trunk?: string }> = {
  BD: { cc: '880', national: /^1[3-9]\d{8}$/, trunk: '0' }, // 01XXXXXXXXX
  IN: { cc: '91', national: /^[6-9]\d{9}$/, trunk: '0' },
  PK: { cc: '92', national: /^3\d{9}$/, trunk: '0' },
  AE: { cc: '971', national: /^5[024568]\d{7}$/, trunk: '0' },
  SA: { cc: '966', national: /^5\d{8}$/, trunk: '0' },
  EG: { cc: '20', national: /^1[0125]\d{8}$/, trunk: '0' },
  MA: { cc: '212', national: /^[67]\d{8}$/, trunk: '0' },
  NP: { cc: '977', national: /^9[78]\d{8}$/ },
};

export function normalizePhone(raw: string | undefined | null, defaultCountry = 'BD'): PhoneResult {
  if (!raw) return { e164: null, valid: false, reason: 'missing' };
  let s = String(raw).trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!/^\+?\d{6,15}$/.test(s)) return { e164: null, valid: false, reason: 'not_a_number' };

  if (s.startsWith('+')) {
    const digits = s.slice(1);
    for (const rule of Object.values(COUNTRY_RULES)) {
      if (digits.startsWith(rule.cc)) {
        const national = digits.slice(rule.cc.length);
        return { e164: '+' + digits, valid: rule.national.test(national), reason: rule.national.test(national) ? undefined : 'bad_format' };
      }
    }
    return { e164: '+' + digits, valid: digits.length >= 8 && digits.length <= 15 };
  }

  const rule = COUNTRY_RULES[defaultCountry.toUpperCase()];
  if (!rule) return { e164: s, valid: s.length >= 8 };
  let national = s;
  // Numbers typed with the country code but without '+', e.g. 8801712345678
  if (national.startsWith(rule.cc) && rule.national.test(national.slice(rule.cc.length))) {
    national = national.slice(rule.cc.length);
  } else if (rule.trunk && national.startsWith(rule.trunk)) {
    national = national.slice(rule.trunk.length);
  }
  const valid = rule.national.test(national);
  return { e164: `+${rule.cc}${national}`, valid, reason: valid ? undefined : 'bad_format' };
}

/** True for obviously fake numbers like 01111111111 or 01234567890. */
export function looksFakePhone(e164: string | null): boolean {
  if (!e164) return false;
  const tail = e164.slice(-8);
  if (/^(\d)\1+$/.test(tail)) return true;
  if ('0123456789'.includes(tail) || '9876543210'.includes(tail)) return true;
  return false;
}
