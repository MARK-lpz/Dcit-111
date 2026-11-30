// Check-out helper: what the guest still owes and a "Collect now" button that opens Billing & Payments
// filtered to that guest, so the payment is taken before they leave.
import { html } from '../lib/react.js';
import { money } from '../lib/format.js';
import { Ic } from './Icon.js';

export const CollectDue = ({ c, tid, name, onGo }) => {
  const list = c.db.bills.filter(b => b.status === 'Unpaid' && b.tid === tid);
  if (!list.length) return null;
  const total = list.reduce((s, b) => s + Number(b.amt), 0);
  const collect = () => {
    if (onGo) onGo();
    c.setSel({ billing: name, billingTid: tid || '' });
    c.go('billing');
  };
  return html`<div className="due-box">
    <div className="due-r due-t"><b>Still to pay</b><b className="mono">${money(total)}</b></div>
    ${list.map(b => html`<div key=${b.id} className="due-r"><span>${b.desc}</span><span className="mono">${money(b.amt)}</span></div>`)}
    <button type="button" className="btn" onClick=${collect}><${Ic} n="card" s=${16}/> Collect now</button>
    <p className="hint">Opens Billing & Payments for ${name}. Come back here to check out once it is paid.</p>
  </div>`;
};
