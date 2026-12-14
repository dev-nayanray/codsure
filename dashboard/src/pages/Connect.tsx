import { useState } from 'react';
import { api } from '../api';
import type { Me } from '../App';

export function Connect({ me, fresh, onRotated }: { me: Me; fresh: { api_key: string; api_secret: string } | null; onRotated: (k: { api_key: string; api_secret: string }) => void }) {
  const [confirming, setConfirming] = useState(false);
  const origin = window.location.origin;
  return (
    <>
      <h1>Connect your store</h1>
      <p className="sub">Install the CODSure plugin, then paste these values in WooCommerce → CODSure.</p>
      <div className="card">
        <label className="f"><span>Service URL</span><div className="secret">{origin}</div></label>
        <label className="f"><span>API key</span><div className="secret">{fresh?.api_key ?? me.api_key}</div></label>
        <label className="f"><span>API secret</span>
          {fresh ? (
            <><div className="secret">{fresh.api_secret}</div><div className="help">Copy it now. For your safety it isn’t shown again.</div></>
          ) : (
            <div className="help">Hidden. Make a new key if you lost it; the old one stops working at once.</div>
          )}
        </label>
        {!confirming ? (
          <button className="btn" onClick={() => setConfirming(true)}>Make a new key</button>
        ) : (
          <div className="row">
            <span className="help">Your store disconnects until you paste the new key.</span>
            <button className="btn danger" onClick={async () => { onRotated(await api('/keys/rotate', { method: 'POST', body: {} })); setConfirming(false); }}>Yes, make a new key</button>
            <button className="btn" onClick={() => setConfirming(false)}>Keep the current key</button>
          </div>
        )}
      </div>
    </>
  );
}
