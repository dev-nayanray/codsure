import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, friendly } from './api';
import { Blocklist } from './pages/Blocklist';
import { Orders } from './pages/Orders';
import { Overview } from './pages/Overview';
import { Settings } from './pages/Settings';
import { Connect } from './pages/Connect';

export interface Me {
  id: string; name: string; email: string; site_url: string; api_key: string;
  plan: string; plan_name: string; plan_status: string;
  usage: { orders_this_month: number; limit: number | null };
  settings: Record<string, any>;
}

type Page = 'overview' | 'orders' | 'blocklist' | 'settings' | 'connect';

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<Page>('overview');
  const [newKeys, setNewKeys] = useState<{ api_key: string; api_secret: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setMe(await api<Me>('/me'));
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) console.error(e);
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (loading) return null;
  if (!me) {
    return (
      <Auth
        onDone={(keys) => {
          if (keys) {
            setNewKeys(keys);
            setPage('connect');
          }
          load();
        }}
      />
    );
  }

  const nav: [Page, string][] = [
    ['overview', 'Overview'], ['orders', 'Orders'], ['blocklist', 'Blocklist'], ['settings', 'Settings'], ['connect', 'Connect store'],
  ];
  return (
    <div className="shell">
      <aside className="side">
        <div className="logo">COD<span>Sure</span></div>
        {nav.map(([id, label]) => (
          <button key={id} className={`nav ${page === id ? 'on' : ''}`} onClick={() => setPage(id)}>{label}</button>
        ))}
        <div className="spacer" />
        <button className="nav" onClick={async () => { await api('/logout', { method: 'POST', body: {} }); setMe(null); }}>Sign out</button>
      </aside>
      <main className="main">
        {page === 'overview' && <Overview me={me} />}
        {page === 'orders' && <Orders />}
        {page === 'blocklist' && <Blocklist />}
        {page === 'settings' && <Settings me={me} onSaved={load} />}
        {page === 'connect' && <Connect me={me} fresh={newKeys} onRotated={(k) => { setNewKeys(k); load(); }} />}
      </main>
    </div>
  );
}

function Auth({ onDone }: { onDone: (keys?: { api_key: string; api_secret: string }) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', site_url: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'signup') {
        const keys = await api<{ api_key: string; api_secret: string }>('/signup', { method: 'POST', body: form });
        onDone(keys);
      } else {
        await api('/login', { method: 'POST', body: { email: form.email, password: form.password } });
        onDone();
      }
    } catch (err) {
      setError(friendly(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <form className="card" onSubmit={submit}>
        <div className="logo" style={{ color: 'var(--ink)', margin: '0 0 6px' }}>COD<span style={{ color: 'var(--brand)' }}>Sure</span></div>
        <p className="sub">{mode === 'login' ? 'Sign in to your store dashboard.' : 'Stop fake cash on delivery orders before you ship them.'}</p>
        {error && <div className="err">{error}</div>}
        {mode === 'signup' && (
          <>
            <label className="f"><span>Store name</span><input value={form.name} onChange={set('name')} required /></label>
            <label className="f"><span>Store address</span><input value={form.site_url} onChange={set('site_url')} placeholder="https://mystore.com" /></label>
          </>
        )}
        <label className="f"><span>Email</span><input type="email" value={form.email} onChange={set('email')} required autoComplete="email" /></label>
        <label className="f"><span>Password</span><input type="password" value={form.password} onChange={set('password')} required minLength={mode === 'signup' ? 10 : 1} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></label>
        <button className="btn primary" style={{ width: '100%' }} disabled={busy}>{mode === 'login' ? 'Sign in' : 'Create free account'}</button>
        <p className="help" style={{ textAlign: 'center', marginTop: 14 }}>
          {mode === 'login' ? 'New here? ' : 'Have an account? '}
          <a href="#" onClick={(e) => { e.preventDefault(); setMode(mode === 'login' ? 'signup' : 'login'); setError(''); }}>
            {mode === 'login' ? 'Create an account' : 'Sign in'}
          </a>
        </p>
      </form>
    </div>
  );
}
