// Activity Logs (admin only): who did what and when, as a timeline grouped by day.
// Quick type chips (sign-ins, failed, bookings, money…), search, person and dates; pages of 25/50/100; Excel and Print.
import { html, useState } from '../../lib/react.js';
import { Badge, Ic, Page, Btn, usePrint, usePage } from '../../components/index.js';
import { fmtD, fmtDT, ymd, parseT, cap, today, dd } from '../../lib/format.js';
import { inRange } from '../../lib/data.js';
import { exportXLSX } from '../../lib/xlsx.js';

// Kind of entry, decided from the message (first match wins). [key, chip label, icon, tone, test]
const TYPES = [
  ['sign', 'Sign-ins', 'key', 'mut', m => /^(Signed in|Signed out|Sign-in refused)/i.test(m)],
  ['fail', 'Failed / locked', 'lock', 'bad', m => /^(Failed sign-in|Account locked)|Wrong password/i.test(m)],
  ['inq', 'Inquiries', 'msg', 'inf', m => /inquir/i.test(m)],
  ['money', 'Money', 'card', 'ok', m => /payment|charge|bill/i.test(m)],
  ['stay', 'Bookings & stays', 'bed', 'pri', m => /reservation|walk-in|allocated|checked (in|out)|stay of|booked/i.test(m)],
  ['room', 'Rooms & repairs', 'tool', 'warn', m => /\broom\b|maintenance/i.test(m)],
  ['acct', 'Accounts & guests', 'user', 'mut', m => /account|password|profile|tenant/i.test(m)],
  ['other', 'Settings & other', 'set', 'mut', () => true],
];
const typeOf = m => TYPES.find(x => x[4](m || ''));
const day = t => { const d = parseT(t); return d ? ymd(d) : ''; };
const time = t => { const d = parseT(t); return d ? d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }) : ''; };
const dayLabel = d => (d === today() ? 'Today' : d === dd(-1) ? 'Yesterday'
  : new Date(d + 'T00:00').toLocaleDateString('en-PH', { weekday: 'long' }) + ', ' + fmtD(d));
const roleText = r => (r === 'tenant' ? 'Old guest account' : cap(r || ''));

export default function ActivityLogs(c) {
  const logs = c.db.logs;
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [who, setWho] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // People: staff by name (with their role), then everyone of a role at once.
  const staff = [...new Map(logs.filter(l => l.r === 'admin' || l.r === 'employee').map(l => [l.u, l.r])).entries()]
    .sort((a, b) => a[0].localeCompare(b[0]));
  const roles = ['guest', 'tenant', 'system'].filter(r => logs.some(l => l.r === r));
  const whoOk = l => !who || (who.startsWith('@') ? l.r === who.slice(1) : l.u === who);

  const needle = q.trim().toLowerCase();
  const base = logs.filter(l => whoOk(l)
    && (!from && !to ? true : inRange(day(l.t), from, to))
    && (!needle || (l.u + ' ' + l.m).toLowerCase().includes(needle)));
  const counts = base.reduce((m, l) => { const k = typeOf(l.m)[0]; m[k] = (m[k] || 0) + 1; return m; }, {});
  const rows = type ? base.filter(l => typeOf(l.m)[0] === type) : base;

  const filtered = q || type || who || from || to;
  const clear = () => { setQ(''); setType(''); setWho(''); setFrom(''); setTo(''); };
  const filterText = [type && TYPES.find(x => x[0] === type)[1], who && (who.startsWith('@') ? roleText(who.slice(1)) : who),
    q && '“' + q + '”', (from || to) && (from ? fmtD(from) : '…') + ' to ' + (to ? fmtD(to) : '…')].filter(Boolean).join(' · ');

  const pg = usePage(rows.length, { sizes: [25, 50, 100], reset: [q, type, who, from, to].join('|') });

  // Day groups over all filtered rows; entries outside the current page are hidden (but printed).
  const groups = [];
  rows.forEach((l, i) => {
    const d = day(l.t);
    if (!groups.length || groups[groups.length - 1].d !== d) groups.push({ d, items: [] });
    groups[groups.length - 1].items.push({ l, i });
  });
  const off = i => !!pg.node && !pg.on(i);

  const [printIt, printNode] = usePrint(c, 'Activity Logs');
  const xlsx = () => c.say(exportXLSX(c, 'Activity Logs', {
    lines: filtered ? ['Filtered: ' + filterText + ' · ' + rows.length + ' of ' + logs.length + ' entries'] : [],
    stats: [['Entries', rows.length], ['Sign-ins', counts.sign || 0], ['Failed / locked', counts.fail || 0]],
    cols: [{ h: 'Time', w: 22 }, { h: 'User', w: 20 }, { h: 'Role', w: 12 }, { h: 'Type', w: 18 }, { h: 'Action', w: 70 }],
    rows: rows.map(l => [fmtDT(l.t), l.u, roleText(l.r), typeOf(l.m)[1], l.m]),
  }));

  return html`<${Page} title="Activity Logs">
    <div className="card lg-bar noprint">
      <div className="lg-chips" role="group" aria-label="Type of activity">
        <button type="button" aria-pressed=${!type} onClick=${() => setType('')}>All <span>${base.length}</span></button>
        ${TYPES.filter(([k]) => counts[k] || type === k).map(([k, l, ic, tone]) => html`<button type="button" key=${k}
          className=${'t-' + tone} aria-pressed=${type === k} onClick=${() => setType(type === k ? '' : k)}>
          <${Ic} n=${ic} s=${13}/>${l} <span>${counts[k] || 0}</span></button>`)}
      </div>
      <div className="lg-filters">
        <label className="ib-search lg-q"><${Ic} n="search" s=${15}/>
          <input type="search" placeholder="Search person or action" aria-label="Search the log" value=${q} onInput=${e => setQ(e.target.value)}/>
        </label>
        <select aria-label="Person" value=${who} onChange=${e => setWho(e.target.value)}>
          <option value="">Everyone</option>
          ${staff.length > 0 && html`<optgroup label="Staff">${staff.map(([n, r]) => html`<option key=${n} value=${n}>${n} (${cap(r)})</option>`)}</optgroup>`}
          ${roles.length > 0 && html`<optgroup label="Others">${roles.map(r => html`<option key=${r} value=${'@' + r}>All ${roleText(r).toLowerCase()}${r === 'system' ? '' : 's'}</option>`)}</optgroup>`}
        </select>
        <label className="lg-d">From<input type="date" value=${from} max=${to || undefined} onChange=${e => setFrom(e.target.value)}/></label>
        <label className="lg-d">To<input type="date" value=${to} min=${from || undefined} onChange=${e => setTo(e.target.value)}/></label>
        ${filtered && html`<${Btn} c="ghost" onClick=${clear}>Clear<//>`}
        <span className="lg-out">
          <${Btn} c="ghost" onClick=${xlsx}><${Ic} n="download" s=${15}/> Excel<//>
          <${Btn} c="ghost" onClick=${printIt}><${Ic} n="print" s=${15}/> Print<//>
        </span>
      </div>
      <p className="hint lg-sum">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}${filtered ? ' of ' + logs.length : ''} · the latest 500 are kept here
        ${counts.fail > 0 && html` · <button type="button" className="lg-warn" onClick=${() => c.go('users')}>${counts.fail} failed sign-in${counts.fail === 1 ? '' : 's'}: check User Management</button>`}</p>
    </div>
    ${filtered && html`<p className="print-only">Filtered: ${filterText}</p>`}

    <div className="card lg-card">
      ${!rows.length && html`<p className="hint" style=${{ margin: 0 }}>No log entries match these filters.</p>`}
      ${groups.map(g => html`<section key=${g.d} className=${'lg-day' + (g.items.every(x => off(x.i)) ? ' pg-off' : '')}>
        <h2 className="lg-dh">${g.d ? dayLabel(g.d) : 'Unknown date'} <span>${g.items.length}</span></h2>
        <ol className="lg-list">
          ${g.items.map(({ l, i }) => {
            const [k, label, ic, tone] = typeOf(l.m);
            return html`<li key=${l.id || i} className=${'lg-row' + (off(i) ? ' pg-off' : '')}>
              <time className="lg-t mono" dateTime=${l.t} title=${fmtDT(l.t)}>${time(l.t)}</time>
              <span className=${'lg-ic t-' + tone} title=${label} aria-label=${label}><${Ic} n=${k === 'sign' && /^Signed out/i.test(l.m) ? 'out' : ic} s=${14}/></span>
              <span className="lg-who"><b>${l.u}</b>${l.r && html` <${Badge} t=${roleText(l.r)}/>`}</span>
              <span className="lg-m">${l.m}</span>
            </li>`;
          })}
        </ol>
      </section>`)}
      ${pg.node}
    </div>
    ${printNode}
  <//>`;
}
