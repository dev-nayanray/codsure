export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? 'GET',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `http_${res.status}`);
  return data as T;
}

const MESSAGES: Record<string, string> = {
  wrong_email_or_password: 'That email and password don’t match.',
  email_taken: 'An account with this email already exists.',
  password_min_10_chars: 'Use at least 10 characters for the password.',
  name_and_valid_email_required: 'Enter your store name and a valid email.',
  invalid_site_url: 'Enter the full store address, like https://mystore.com.',
  expire_must_be_after_reminder: 'Auto-cancel must come after the reminder.',
  invalid_phone: 'That phone number doesn’t look right.',
};

export const friendly = (e: unknown) =>
  e instanceof ApiError ? MESSAGES[e.code] ?? `Something went wrong (${e.code}).` : 'Network error, please try again.';
