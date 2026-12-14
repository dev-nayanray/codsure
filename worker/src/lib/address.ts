// Heuristic address quality check. Returns 0 (fine) to 1 (junk) with reasons.
// A Workers AI check can be layered on top later; heuristics keep the MVP free and fast.

export interface AddressInput {
  address_1?: string;
  address_2?: string;
  city?: string;
  state?: string;
  postcode?: string;
  country?: string;
}

const JUNK_WORDS = ['test', 'asdf', 'qwerty', 'fake', 'xxx', 'abc', 'na', 'n/a', 'none', 'nothing', 'no address'];

export function addressQuality(a: AddressInput): { junk: number; reasons: string[] } {
  const reasons: string[] = [];
  const line = [a.address_1, a.address_2].filter(Boolean).join(' ').trim();
  const lower = line.toLowerCase();
  let junk = 0;

  if (line.length === 0) {
    return { junk: 1, reasons: ['address_missing'] };
  }
  if (line.length < 12) {
    junk += 0.5;
    reasons.push('address_too_short');
  }
  if (JUNK_WORDS.some((w) => lower === w || lower.split(/\s+/).includes(w))) {
    junk += 0.6;
    reasons.push('address_placeholder_text');
  }
  if (/(.)\1{3,}/.test(lower)) {
    junk += 0.4;
    reasons.push('address_repeated_characters');
  }
  // Keyboard mash: long runs of consonants with no vowels (Latin script only)
  if (/[bcdfghjklmnpqrstvwxz]{6,}/.test(lower)) {
    junk += 0.4;
    reasons.push('address_keyboard_mash');
  }
  const words = lower.split(/[\s,]+/).filter((w) => w.length > 1);
  if (words.length < 2) {
    junk += 0.3;
    reasons.push('address_one_word');
  }
  if (!a.city || a.city.trim().length < 2) {
    junk += 0.2;
    reasons.push('city_missing');
  }
  return { junk: Math.min(1, junk), reasons };
}

export function normalizeAddress(a: AddressInput): string {
  return [a.address_1, a.address_2, a.city, a.postcode, a.country]
    .filter(Boolean)
    .join('|')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}|]+/gu, '');
}
