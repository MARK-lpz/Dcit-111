// Settings → Limits & alerts (admin only): booking limits the server checks, the points at which things count as
// overdue (red tag, dashboard, one bell notice) and the almost-full and sign-in lock thresholds.
import { html, useState } from '../../lib/react.js';
import { act } from '../../lib/api.js';
import { useModal, ask } from '../../components/index.js';
import { LIMITS, limitsOf } from '../../lib/data.js';

const GROUPS = [
  ['Booking limits', 'Checked by the server on every booking. The website ones also show on the guest reservation form.', ['ahead', 'maxNights', 'units', 'waiting']],
  ['Overdue alerts', 'Past these, the item gets a red Overdue tag on its page, shows in Needs on the dashboard, and the staff get one bell notice.', ['resHours', 'billDays', 'maintDays', 'inqHours']],
  ['Front desk and security', '', ['noShowHours', 'almostFull', 'lockTries', 'lockMinutes']],
];

// What is wrong with one value ('' when it is fine). Same rule as the server.
const problem = (k, raw) => {
  const [, lo, hi] = LIMITS[k];
  const s = String(raw ?? '').trim();
  if (s === '') return 'Enter a number.';
  if (!/^\d+$/.test(s)) return 'Use a whole number.';
  const v = Number(s);
  return v < lo || v > hi ? 'Enter a number from ' + lo + ' to ' + hi + '.' : '';
};

export default function LimitsSettings(c) {
  const now = limitsOf(c.db);
  const [v, setV] = useState(() => Object.fromEntries(Object.keys(LIMITS).map(k => [k, String(now[k])])));
  const [busy, setBusy] = useState(false);
  const [sm, node] = useModal();
  const errs = Object.fromEntries(Object.keys(LIMITS).map(k => [k, problem(k, v[k])]));
  const bad = Object.values(errs).some(Boolean);
  const changed = Object.keys(LIMITS).filter(k => !errs[k] && Number(v[k]) !== now[k]);
  const isDefault = Object.keys(LIMITS).every(k => String(v[k]) === String(LIMITS[k][0]));

  const save = e => {
    e.preventDefault();
    if (bad || !changed.length) return;
    ask(sm, {
      title: 'Save limits & alerts?',
      note: changed.map(k => LIMITS[k][3] + ': ' + now[k] + ' → ' + Number(v[k]) + ' ' + LIMITS[k][4]).join(' · ') + '. They apply right away, and employees are notified.',
      cta: 'Save limits',
    }, async () => {
      setBusy(true);
      const limits = Object.fromEntries(Object.keys(LIMITS).map(k => [k, Number(v[k])]));
      await act(c, 'PUT', '/settings', { ...c.db.settings, limits, limitsOnly: true }, 'Limits & alerts saved – employees are notified');
      setBusy(false);
    });
  };

  return html`<form className="card lim" onSubmit=${save} noValidate style=${{ maxWidth: 760 }}>
    ${GROUPS.map(([title, note, keys]) => html`<fieldset key=${title} className="lim-group">
      <legend>${title}</legend>
      ${note && html`<p className="note lim-note">${note}</p>`}
      ${keys.map(k => {
        const [def, lo, hi, label, unit, help] = LIMITS[k];
        const id = 'lim-' + k;
        return html`<div key=${k} className="lim-row">
          <label htmlFor=${id} className="lim-l"><b>${label}</b><span className="hint">${help} Default ${def}.</span></label>
          <div className="lim-in">
            <input id=${id} type="number" inputMode="numeric" min=${lo} max=${hi} step="1" value=${v[k]}
              aria-invalid=${errs[k] ? true : undefined} aria-describedby=${errs[k] ? id + '-e' : undefined}
              onChange=${e => { const x = e.target.value; setV(o => ({ ...o, [k]: x })); }}/>
            <span className="hint">${unit}</span>
          </div>
          ${errs[k] && html`<p className="lim-err" id=${id + '-e'} role="alert">${errs[k]}</p>`}
        </div>`;
      })}
    </fieldset>`)}
    <div className="row lim-acts">
      <button className="btn" disabled=${busy || bad || !changed.length}>${busy ? 'Saving…' : changed.length ? 'Save ' + changed.length + ' change' + (changed.length === 1 ? '' : 's') : 'No changes'}</button>
      <button type="button" className="btn ghost" disabled=${busy || isDefault}
        onClick=${() => setV(Object.fromEntries(Object.entries(LIMITS).map(([k, d]) => [k, String(d[0])])))}>Back to defaults</button>
    </div>
    ${node}
  </form>`;
}
