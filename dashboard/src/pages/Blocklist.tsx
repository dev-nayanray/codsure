import { useEffect, useState } from 'react';
import { api, friendly } from '../api';

interface Entry { id: string; kind: string; label: string; note: string; created_at: number }

export function Blocklist() {
  const [list, setList] = useState<Entry[]>([]);
  const [form, setForm] = useState({ kind: 'phone', value: '', note: '' });
  const [error, setError] = useState('');
  const load = () => api<{ entries: Entry[] }>('/blocklist').then((r) => setList(r.entries));
  useEffect(() => void load(), []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/blocklist', { method: 'POST', body: form });
      setForm({ ...form, value: '', note: '' });
      load();
    } catch (err) {
      setError(friendly(err));
    }
  }

  return (
    <>
      <h1>Blocklist</h1>
      <p className="sub">Orders from these buyers get a risk score of 100. With checkout hiding on, they won’t see cash on delivery at all.</p>
      <form className="card toolbar" onSubmit={add}>
        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
          <option value="phone">Phone</option><option value="email">Email</option><option value="ip">IP address</option>
        </select>
        <input required placeholder={form.kind === 'phone' ? '01XXXXXXXXX' : form.kind === 'email' ? 'name@example.com' : '203.0.113.7'} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
        <input placeholder="Note (optional)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        <button className="btn primary">Add</button>
      </form>
      {error && <div className="err">{error}</div>}
      <div className="card" style={{ padding: 0 }}>
        <table>
          <thead><tr><th>Type</th><th>Value</th><th>Note</th><th>Added</th><th /></tr></thead>
          <tbody>
            {list.map((b) => (
              <tr key={b.id}>
                <td>{b.kind}</td><td>{b.label}</td><td>{b.note}</td><td>{new Date(b.created_at).toLocaleDateString()}</td>
                <td><button className="btn small danger" onClick={async () => { await api(`/blocklist/${b.id}`, { method: 'DELETE', body: {} }); load(); }}>Remove</button></td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={5} className="sub" style={{ padding: 24 }}>Nobody blocked yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
