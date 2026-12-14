import { useState } from 'react';
import { api, friendly } from '../api';
import type { Me } from '../App';

export function Settings({ me, onSaved }: { me: Me; onSaved: () => void }) {
  const [f, setF] = useState<Record<string, any>>({ name: me.name, site_url: me.site_url, ...me.settings });
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/settings', { method: 'PUT', body: f });
      setMsg({ ok: 'Saved.' });
      onSaved();
    } catch (err) {
      setMsg({ err: friendly(err) });
    }
  }

  return (
    <form onSubmit={save}>
      <h1>Settings</h1>
      <p className="sub">How CODSure treats your cash on delivery orders.</p>
      {msg.ok && <div className="ok">{msg.ok}</div>}
      {msg.err && <div className="err">{msg.err}</div>}
      <div className="card">
        <div className="two">
          <label className="f"><span>Store name</span><input value={f.name} onChange={set('name')} /></label>
          <label className="f"><span>Store address</span><input value={f.site_url} onChange={set('site_url')} placeholder="https://mystore.com" />
            <div className="help">Confirmations are only sent back to this address.</div></label>
          <label className="f"><span>WhatsApp number for confirmations</span><input value={f.whatsapp_number} onChange={set('whatsapp_number')} placeholder="8801XXXXXXXXX" />
            <div className="help">Buyers send a prefilled message to this number. Messages buyers send you are free.</div></label>
          <label className="f"><span>Default country for phone numbers</span><input value={f.default_country} onChange={set('default_country')} maxLength={2} /></label>
          <label className="f"><span>Remind the buyer after (hours)</span><input type="number" min={1} max={72} value={f.reminder_hours} onChange={set('reminder_hours')} /></label>
          <label className="f"><span>Cancel if not confirmed after (hours)</span><input type="number" min={2} max={168} value={f.expire_hours} onChange={set('expire_hours')} />
            <div className="help">Cancelled orders go back into stock.</div></label>
          <label className="f"><span>Block orders at risk score (0 = never)</span><input type="number" min={0} max={100} value={f.block_threshold} onChange={set('block_threshold')} /></label>
          <label className="f"><span>Skip confirmation below score (0 = always ask)</span><input type="number" min={0} max={100} value={f.auto_allow_below} onChange={set('auto_allow_below')} /></label>
          <label className="f"><span>Hide COD at checkout from score (0 = only blocklist)</span><input type="number" min={0} max={100} value={f.hide_cod_threshold} onChange={set('hide_cod_threshold')} /></label>
          <label className="f"><span>Cost of one refused parcel</span>
            <div className="row"><input type="number" min={0} value={f.return_cost} onChange={set('return_cost')} style={{ flex: 1 }} /><input value={f.currency} onChange={set('currency')} maxLength={3} style={{ width: 80 }} /></div>
            <div className="help">Used for the “estimated saved” figure.</div></label>
        </div>
        <button className="btn primary">Save settings</button>
      </div>
    </form>
  );
}
