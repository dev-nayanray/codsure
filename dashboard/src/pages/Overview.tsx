import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Me } from '../App';

interface Stats {
  days: number; total: number; confirmed: number; pending: number; cancelled: number; blocked: number; refused: number;
  delivered: number; high_risk: number; confirmation_rate: number | null; stopped_orders: number; stopped_value: number;
  estimated_saved: number | null; currency: string;
  daily: { day: string; orders: number; confirmed: number; stopped: number }[];
}

const fmt = (n: number, cur: string) => `${n.toLocaleString(undefined, { maximumFractionDigits: 0 })} ${cur}`;

export function Overview({ me }: { me: Me }) {
  const [days, setDays] = useState(30);
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => { api<Stats>(`/stats?days=${days}`).then(setS); }, [days]);
  const max = Math.max(1, ...(s?.daily.map((d) => d.orders) ?? [1]));
  const limit = me.usage.limit;

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{me.name}</h1>
          <p className="sub">Cash on delivery orders checked by CODSure.</p>
        </div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
        </select>
      </div>
      {s && (
        <>
          <div className="grid">
            <Kpi label="COD orders" value={s.total} hint={`${s.pending} waiting for the buyer`} />
            <Kpi label="Confirmation rate" value={s.confirmation_rate === null ? '–' : `${s.confirmation_rate}%`} hint={`${s.confirmed} confirmed`} />
            <Kpi label="Stopped before shipping" value={s.stopped_orders} hint={`${s.cancelled} cancelled or unconfirmed, ${s.blocked} blocked`} />
            <Kpi
              label={s.estimated_saved !== null ? 'Estimated saved' : 'Value not shipped'}
              value={s.estimated_saved !== null ? fmt(s.estimated_saved, s.currency) : fmt(s.stopped_value, s.currency)}
              hint={s.estimated_saved !== null ? 'Return cost × orders stopped' : 'Set your return cost in Settings'}
            />
            <Kpi label="Refused at the door" value={s.refused} hint={`${s.high_risk} high-risk orders`} />
          </div>
          <div className="card">
            <strong>Orders per day</strong>
            {s.daily.length === 0 ? (
              <p className="sub" style={{ marginTop: 12 }}>No COD orders yet. Connect your store to start.</p>
            ) : (
              <>
                <div className="bars">
                  {s.daily.map((d) => (
                    <div className="bar" key={d.day} title={`${d.day}: ${d.orders} orders, ${d.confirmed} confirmed, ${d.stopped} stopped`} style={{ height: `${(d.orders / max) * 100}%` }}>
                      <div className="c" style={{ flex: d.confirmed }} />
                      <div className="s" style={{ flex: d.stopped }} />
                      <div style={{ flex: Math.max(0, d.orders - d.confirmed - d.stopped), background: '#d9ded9' }} />
                    </div>
                  ))}
                </div>
                <div className="legend"><span><i style={{ background: 'var(--brand)' }} />Confirmed</span><span><i style={{ background: '#f2a39b' }} />Stopped</span><span><i style={{ background: '#d9ded9' }} />Other</span></div>
              </>
            )}
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{me.plan_name} plan</strong>
              <span className="help">{me.usage.orders_this_month} {limit ? `of ${limit}` : ''} orders this month</span>
            </div>
            {limit && <div className="usage"><div style={{ width: `${Math.min(100, (me.usage.orders_this_month / limit) * 100)}%` }} /></div>}
          </div>
        </>
      )}
    </>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      <div className="hint">{hint}</div>
    </div>
  );
}
