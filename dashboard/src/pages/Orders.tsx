import { useEffect, useState } from 'react';
import { api } from '../api';

interface Order {
  code: string; wc_order_id: string; status: string; phone_last4: string | null; total: number; currency: string;
  risk_score: number; risk_level: string; risk_reasons: string[]; confirm_method: string | null; created_at: number;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Waiting', confirmed: 'Confirmed', cancelled: 'Cancelled', expired: 'Not confirmed', delivered: 'Delivered',
  refused: 'Refused', blocked: 'Blocked', allowed: 'Not held',
};

export function Orders() {
  const [status, setStatus] = useState('');
  const [risk, setRisk] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ orders: Order[]; has_more: boolean } | null>(null);

  const load = () => {
    const p = new URLSearchParams({ page: String(page) });
    if (status) p.set('status', status);
    if (risk) p.set('risk', risk);
    if (q) p.set('q', q);
    api(`/orders?${p}`).then(setData);
  };
  useEffect(load, [status, risk, page]);

  async function act(code: string, to: 'confirmed' | 'cancelled') {
    await api(`/orders/${code}/status`, { method: 'POST', body: { status: to } });
    load();
  }

  return (
    <>
      <h1>Orders</h1>
      <p className="sub">Every COD order with its risk score. Phone numbers are stored only as a one-way hash.</p>
      <div className="toolbar">
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={risk} onChange={(e) => { setRisk(e.target.value); setPage(1); }}>
          <option value="">Any risk</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
        </select>
        <form onSubmit={(e) => { e.preventDefault(); setPage(1); load(); }} className="row">
          <input placeholder="Order #, code or last 4 digits" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn">Search</button>
        </form>
      </div>
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Order</th><th>Placed</th><th>Phone</th><th>Total</th><th>Risk</th><th>Status</th><th /></tr></thead>
          <tbody>
            {data?.orders.map((o) => (
              <tr key={o.code}>
                <td><strong>#{o.wc_order_id}</strong><div className="reasons">{o.code}</div></td>
                <td>{new Date(o.created_at).toLocaleString()}</td>
                <td>{o.phone_last4 ? `•••${o.phone_last4}` : '–'}</td>
                <td>{o.total.toLocaleString()} {o.currency}</td>
                <td><span className={`badge b-${o.risk_level}`}>{o.risk_score}</span><div className="reasons">{o.risk_reasons.join(', ')}</div></td>
                <td><span className={`badge b-${o.status}`}>{STATUS_LABEL[o.status] ?? o.status}</span>{o.confirm_method && <div className="reasons">via {o.confirm_method}</div>}</td>
                <td>
                  {(o.status === 'pending' || o.status === 'blocked') && (
                    <div className="row">
                      <button className="btn small" onClick={() => act(o.code, 'confirmed')}>Confirm</button>
                      <button className="btn small danger" onClick={() => act(o.code, 'cancelled')}>Cancel</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {data && data.orders.length === 0 && <tr><td colSpan={7} className="sub" style={{ padding: 24 }}>No orders match.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn small" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="help">Page {page}</span>
        <button className="btn small" disabled={!data?.has_more} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </>
  );
}
