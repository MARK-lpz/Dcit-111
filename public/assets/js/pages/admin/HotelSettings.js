// Settings → Hotel tab (admin only): hotel profile and the online-reservations switch.
import { html, useState } from '../../lib/react.js';
import { act } from '../../lib/api.js';
import { Ic, useModal, ask } from '../../components/index.js';
import { FEE_UNITS } from '../../lib/amenities.js';

const SOCIAL = [
  ['fb', 'Facebook page', 'fb', 'https://facebook.com/yourinn'],
  ['msgr', 'Messenger link', 'msgr', 'https://m.me/yourinn'],
  ['ig', 'Instagram', 'ig', 'https://instagram.com/yourinn'],
];

const FIELDS = [
  ['name', 'Hotel name'],
  ['cur', 'Currency symbol'],
  ['cin', 'Check-in time', 'time'],
  ['cout', 'Check-out time', 'time'],
  ['email', 'Contact email', 'email'],
  ['phone', 'Contact phone', 'tel'],
];

export default function HotelSettings(c) {
  const [v, setV] = useState({ ...c.db.settings, online: c.db.settings.online !== false, fees: c.db.settings.fees || [] });
  const [busy, setBusy] = useState(false);
  const [sm, node] = useModal();
  const set = (k, x) => setV(o => ({ ...o, [k]: x }));
  const setFee = (i, k, x) => setV(o => ({ ...o, fees: o.fees.map((f, j) => (j === i ? { ...f, [k]: x } : f)) }));
  const addFee = () => setV(o => ({ ...o, fees: [...o.fees, { n: '', a: '', u: 'once' }] }));
  const dropFee = i => setV(o => ({ ...o, fees: o.fees.filter((_, j) => j !== i) }));

  // Confirm first: the new details show on the guest page and employees are notified.
  const save = e => {
    e.preventDefault();
    ask(sm, { title: 'Save hotel settings?', note: 'The changes show on the guest page and in receipts, and employees are notified.', cta: 'Save settings' }, saveNow);
  };
  const saveNow = async () => {
    setBusy(true);
    const fees = v.fees.filter(f => String(f.n || '').trim()).map(f => ({ n: String(f.n).trim(), a: +f.a || 0, u: f.u || 'once' }));
    await act(c, 'PUT', '/settings', { ...v, fees }, 'Settings saved – employees are notified');
    setBusy(false);
  };

  return html`<div style=${{ maxWidth: 640 }}>
      <form className="card" onSubmit=${save}>
        <h2>Hotel profile</h2>
        ${FIELDS.map(f => html`<label key=${f[0]}>${f[1]}
          <input type=${f[2] || 'text'} required value=${v[f[0]] || ''} onChange=${e => set(f[0], e.target.value)}/>
        </label>`)}
        <h2 style=${{ marginTop: 8 }}>Social links</h2>
        <p className="note" style=${{ marginTop: -6 }}>Shown as icons at the bottom of the guest page. Leave empty to hide.</p>
        ${SOCIAL.map(([k, l, ic, ph]) => html`<label key=${k}><span className="row" style=${{ gap: 6 }}><${Ic} n=${ic} s=${15}/>${l}</span>
          <input type="url" placeholder=${ph} value=${v[k] || ''} onChange=${e => set(k, e.target.value.trim())}/>
        </label>`)}

        <h2 style=${{ marginTop: 8 }}>Standard fees</h2>
        <p className="note" style=${{ marginTop: -6 }}>Extras such as late check-out or an extra bed. Guests see them in the room details, and staff add them in one click in Billing &amp; Payments.</p>
        <div className="fees">
          ${v.fees.map((f, i) => html`<div key=${i} className="fee-row">
            <input aria-label="Fee name" placeholder="e.g. Late check-out" maxLength="40" value=${f.n} onChange=${e => setFee(i, 'n', e.target.value)}/>
            <input aria-label="Amount" type="number" min="0" step="0.01" placeholder="Amount" value=${f.a} onChange=${e => setFee(i, 'a', e.target.value)}/>
            <select aria-label="Charged" value=${f.u} onChange=${e => setFee(i, 'u', e.target.value)}>
              ${FEE_UNITS.map(([u, l]) => html`<option key=${u} value=${u}>${l}</option>`)}
            </select>
            <button type="button" className="ibtn" aria-label="Remove fee" onClick=${() => dropFee(i)}><${Ic} n="x" s=${16}/></button>
          </div>`)}
          ${v.fees.length < 10 && html`<button type="button" className="btn ghost sm" onClick=${addFee}><${Ic} n="plus" s=${15}/> Add fee</button>`}
        </div>

        <h2 style=${{ marginTop: 8 }}>Guest page</h2>
        <label className="chk">
          <input type="checkbox" checked=${v.online} onChange=${e => set('online', e.target.checked)}/>
          <span>Accept online reservations
            <span className="help">When this is off, the guest page still shows rooms and prices but asks guests to call or message instead of reserving. Employees are notified when you change it.</span>
          </span>
        </label>
        <button className="btn" disabled=${busy}>${busy ? 'Saving…' : 'Save settings'}</button>
      </form>
      ${node}
    </div>`;
}
