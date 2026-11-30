// Dashboard (both roles), same shape for each so the two sides feel connected:
//   4 key numbers → "Needs you" (only what this role can act on) → bed board → occupancy calendar → 7-day chart.
// The full lists live on their own pages (Allocation, Billing, Maintenance, Guest Inquiries, Activity Logs).
import { html } from '../../lib/react.js';
import { Ic, Page, Btn, useModal, ask } from '../../components/index.js';
import { RoomCards, useBedSheet, stayActions } from './BedBoard.js';
import { act } from '../../lib/api.js';
import { reportIssue, issueType, whereOf } from './ReportIssue.js';
import { today, fmtD, money, addDays } from '../../lib/format.js';
import { roomName, tenantName, resStay, bedsUsedOn, unitPlace } from '../../lib/data.js';

const stayName = (db, a) => tenantName(db, a.tid) || a.tenant;
const sum = (list, f) => list.reduce((s, x) => s + Number(f(x) || 0), 0);
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const last7 = t => Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
const weekday = d => new Date(d + 'T00:00:00').toLocaleDateString([], { weekday: 'short' });

// Figures both roles share.
function overview(db) {
  const t = today();
  const beds = sum(db.rooms, r => r.beds);
  const inHouse = db.allocs.filter(a => a.status === 'Checked In').length;
  const arrivals = db.allocs.filter(a => a.status === 'Reserved' && a.in <= t).sort((a, b) => a.in.localeCompare(b.in));
  const departures = db.allocs.filter(a => a.status === 'Checked In' && a.out <= t).sort((a, b) => a.out.localeCompare(b.out));
  const pct = beds ? Math.round((inHouse / beds) * 100) : 0;
  return { t, beds, inHouse, pct, arrivals, departures };
}

// A payment's day (paid_at may carry a time).
const paidOn = b => String(b.paid_at || b.date || '').slice(0, 10);

/* ---------- pieces ------------------------------------------------- */

// One small bar chart of a single measure per day (no legend: the title names it).
// Hover or focus a bar for its exact value; the last bar (today) is labelled directly; a hidden table reads it out.
// onPick(day): each bar is a button (pickTip says what it opens).
function DayBars({ title, sub, days, fmt, max, empty, onPick, pickTip }) {
  const top = max || Math.max(1, ...days.map(x => x.v));
  const none = !max && days.every(x => !x.v);
  return html`<div className="card dbars">
    <div className="ch"><h2>${title}</h2>${sub && html`<span className="hint">${sub}</span>`}</div>
    <div className=${'db-plot' + (onPick ? ' pick' : '')} aria-hidden=${onPick ? undefined : 'true'}>
      ${none ? html`<span className="db-empty">${empty || 'Nothing in the last 7 days.'}</span>` : html`<span className="db-max">${fmt(top)}</span>`}
      ${days.map((x, i) => {
        const last = i === days.length - 1;
        const tip = fmtD(x.d) + ': ' + fmt(x.v);
        const bar = html`${last && !none && html`<span className="db-val">${fmt(x.v)}</span>`}
          <i style=${{ height: (x.v > 0 ? Math.max(3, (x.v / top) * 100) : 0) + '%' }}></i>`;
        return onPick
          ? html`<button type="button" key=${x.d} className=${'db-col' + (last ? ' today' : '')} data-tip=${tip + ' · click to ' + pickTip}
              aria-label=${tip + '. ' + pickTip} onClick=${() => onPick(x.d)}>${bar}</button>`
          : html`<div key=${x.d} className=${'db-col' + (last ? ' today' : '')} tabIndex="0" data-tip=${tip}>${bar}</div>`;
      })}
    </div>
    <div className="db-x" aria-hidden="true">${days.map((x, i) => html`<span key=${x.d}>${i === days.length - 1 ? 'Today' : weekday(x.d)}</span>`)}</div>
    <table className="vh"><caption>${title}</caption><tbody>
      ${days.map(x => html`<tr key=${x.d}><th scope="row">${fmtD(x.d)}</th><td>${fmt(x.v)}</td></tr>`)}
    </tbody></table>
  </div>`;
}

// "Needs you": one row per thing to do, most urgent first. Each row has one button.
// item: { k, ic, tone: 'bad'|'warn'|'inf', text, sub, btn: [label, onClick, primary?], n }
// Clicking the text opens the details (or the page); the button does the main action; chips are one-tap actions.
function Needs({ title, items }) {
  return html`<div className="card needs" id="needs">
    <div className="ch"><h2>${title}</h2>${items.length > 0 && html`<span className="badge warn">${items.reduce((s, x) => s + (x.n || 1), 0)}</span>`}</div>
    ${items.length
      ? html`<ul>${items.map(x => html`<li key=${x.k} className="need">
          <span className=${'need-ic ' + (x.tone || 'inf')} aria-hidden="true"><${Ic} n=${x.ic} s=${16}/></span>
          <button type="button" className="need-tx" onClick=${x.open || (x.btn && x.btn[1])} title=${x.openTip || 'Open'}>
            <b>${x.text}</b>${x.sub && html`<span className="hint">${x.sub}</span>`}
          </button>
          ${x.chips && html`<span className="need-chips">${x.chips.map(ch => html`<button type="button" key=${ch[0]} className="chip-ok" title=${ch[2]} onClick=${ch[1]}><${Ic} n="check" s=${13}/>${ch[0]}</button>`)}</span>`}
          ${x.btn && html`<${Btn} c=${x.btn[2] ? undefined : 'ghost'} onClick=${x.btn[1]}>${x.btn[0]}<//>`}
        </li>`)}</ul>`
      : html`<p className="need-none"><${Ic} n="check" s=${18}/> All caught up. Nothing needs you right now.</p>`}
  </div>`;
}

// A number card that is also a button (goes to the page or the section behind the number).
const Tile = ({ l, v, hint, warn, bar, onClick, tip }) => html`<button type="button" className="card stat dtile" onClick=${onClick} title=${tip}>
  <span className="l">${l}</span>
  <span className="v mono">${v}</span>
  ${bar !== undefined && html`<span className="bar" aria-hidden="true"><i style=${{ width: bar + '%' }}/></span>`}
  <span className=${'hint' + (warn ? ' warn-t' : '')}>${hint}</span>
  <span className="dtile-go" aria-hidden="true"><${Ic} n="arrow" s=${14}/></span>
</button>`;

const openCalendar = c => d => { c.setSel({ calendar: d }); c.go('calendar'); };
// Reports page on one day (Financial = the admin's sales report).
const openReport = (c, report) => d => { c.setSel({ report, from: d, to: d }); c.go('reports'); };

// Scroll to a section of the dashboard.
const jump = id => () => {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
};

/* ---------- admin ---------------------------------------------------- */

function AdminDash(c) {
  const { db } = c;
  const o = overview(db);
  const month = o.t.slice(0, 7);
  const paid = db.bills.filter(b => b.status === 'Paid' && paidOn(b).slice(0, 7) === month);
  const unpaid = db.bills.filter(b => b.status === 'Unpaid');
  const go = p => () => c.go(p);
  const collect = (name, tid) => () => { c.setSel({ billing: name, billingTid: tid || '' }); c.go('billing'); };
  const [sm, node] = useModal();
  const [pick, sheet] = useBedSheet(c, sm);

  const items = [];
  // Reservations and walk-in requests waiting for a decision.
  db.res.filter(r => r.status === 'Pending').sort((a, b) => a.date.localeCompare(b.date)).forEach(r => items.push({
    k: 'r' + r.ref, ic: 'key', tone: 'warn',
    text: (r.src === 'walkin' ? 'Walk-in from ' + r.by + ': ' : 'Reservation ' + r.ref + ': ') + r.name + ' · ' + roomName(db, r.room),
    sub: resStay(r) + (r.note ? ' · “' + r.note + '”' : ''),
    btn: ['Review', go('allocation'), true],
  }));
  // Charge requests from employees.
  (db.creq || []).filter(q => q.status === 'Pending').forEach(q => items.push({
    k: 'c' + q.id, ic: 'card', tone: 'warn',
    text: 'Charge request: ' + q.desc + ' · ' + money(q.amt), sub: 'For ' + q.tenant + ' · asked by ' + q.by,
    btn: ['Review', () => { c.setSel({ billingView: 'req' }); c.go('billing'); }, true],
  }));
  // Guests who left owing money.
  const inHouseT = new Set(db.allocs.filter(a => a.status === 'Checked In' || a.status === 'Reserved').map(a => a.tid));
  const owed = {};
  unpaid.filter(b => !inHouseT.has(b.tid)).forEach(b => { const k = b.tid || b.tenant; owed[k] = owed[k] || { name: b.tenant, tid: b.tid, amt: 0, n: 0 }; owed[k].amt += Number(b.amt); owed[k].n++; });
  Object.entries(owed).forEach(([k, x]) => items.push({
    k: 'o' + k, ic: 'card', tone: 'bad', text: x.name + ' left owing ' + money(x.amt), sub: plural(x.n, 'unpaid bill') + ' · no active stay',
    btn: ['Collect', collect(x.name, x.tid)],
  }));
  // Late check-outs and no-shows (summed up; the employee handles them at the desk).
  const lateOut = o.departures.filter(a => a.out < o.t).length;
  if (lateOut) items.push({ k: 'lo', n: lateOut, ic: 'clock', tone: 'bad', text: plural(lateOut, 'guest is', 'guests are') + ' past their check-out date',
    sub: 'Extend the stay or check them out', btn: ['Allocation', go('allocation')] });
  const noShow = o.arrivals.filter(a => a.in < o.t).length;
  if (noShow) items.push({ k: 'ns', n: noShow, ic: 'clock', tone: 'warn', text: plural(noShow, 'reserved guest has', 'reserved guests have') + ' not arrived',
    sub: 'Their check-in date has passed. Cancel the stay to free the unit.', btn: ['Allocation', go('allocation')] });
  // New issue reports from employees, not started yet (oldest first). Open shows the report's details.
  db.maint.filter(m => m.status === 'Open').sort((a, b) => String(a.at || a.date).localeCompare(String(b.at || b.date))).forEach(m => items.push({
    k: 'm' + m.id, ic: 'tool', tone: 'warn', text: 'New report · ' + issueType(m) + ': ' + m.issue + ' · ' + whereOf(db, m),
    sub: [m.by && 'Reported by ' + m.by, fmtD(m.date)].filter(Boolean).join(' · '),
    btn: ['Open', () => { c.setSel({ maint: m.id, at: Date.now() }); c.go('maint'); }, true],
  }));
  // Locked staff accounts.
  (db.users || []).filter(u => u.active && u.lock > Date.now()).forEach(u => items.push({
    k: 'u' + u.id, ic: 'lock', tone: 'bad', text: u.name + '’s account is locked', sub: 'After 5 wrong passwords. Reset the password to unlock it.',
    btn: ['Users', go('users')],
  }));
  const waitingInq = db.inq.filter(q => !q.ans_by && !q.spam).length;
  if (waitingInq) items.push({ k: 'iq', n: waitingInq, ic: 'msg', tone: 'inf', text: plural(waitingInq, 'guest inquiry', 'guest inquiries') + ' waiting for a reply',
    sub: 'You or an employee can answer', btn: ['Open', go('inq')] });
  const waiting = items.reduce((s, x) => s + (x.n || 1), 0);

  const days = last7(o.t);
  const occ = days.map(d => ({ d, v: o.beds ? Math.round((bedsUsedOn(db, d, o.t) / o.beds) * 100) : 0 }));
  const rev = days.map(d => ({ d, v: sum(db.bills.filter(b => b.status === 'Paid' && paidOn(b) === d), b => b.amt) }));
  const pctFmt = v => v + '%';

  return html`<${Page} title="Dashboard" sub=${fmtD(o.t) + ' · what needs your decision and how the inn is doing'}>
    <div className="grid stats dstats">
      <${Tile} l="Occupancy" v=${o.pct + '%'} bar=${o.pct} hint=${o.inHouse + ' of ' + o.beds + ' units checked in'} onClick=${jump('bedboard')} tip="Show the bed board"/>
      <${Tile} l="Revenue this month" v=${money(sum(paid, b => b.amt))} hint=${plural(paid.length, 'payment')} onClick=${go('reports')} tip="Open Reports"/>
      <${Tile} l="Unpaid balance" v=${money(sum(unpaid, b => b.amt))} hint=${plural(unpaid.length, 'unpaid bill')} onClick=${go('billing')} tip="Open Billing"/>
      <${Tile} l="Waiting on you" v=${waiting} warn=${waiting > 0} hint=${waiting ? 'See Needs your decision' : 'Nothing to decide'} onClick=${jump('needs')} tip="Show the list"/>
    </div>
    <${Needs} title="Needs your decision" items=${items}/>
    <${RoomCards} c=${c} pick=${pick}/>
    <div className="grid two">
      <${DayBars} title="Occupancy, last 7 days" sub="Share of beds used each night · click a bar for that night" days=${occ} fmt=${pctFmt} max=${100}
        onPick=${openCalendar(c)} pickTip="open the calendar"/>
      <${DayBars} title="Revenue, last 7 days" sub=${'Collected this week: ' + money(sum(rev, x => x.v)) + ' · click a bar for that day'} days=${rev} fmt=${money}
        onPick=${openReport(c, 'Financial')} pickTip="open that day's sales report"/>
    </div>
    ${sheet}${node}
  <//>`;
}

/* ---------- employee ------------------------------------------------- */

function EmployeeDash(c) {
  const { db, user } = c;
  const o = overview(db);
  const [sm, node] = useModal();
  const go = p => () => c.go(p);
  const me = String(user && user.id);
  const mine = b => (b.recv_id ? b.recv_id === me : b.recv_by === (user && user.name));

  const { checkIn, checkOut } = stayActions(c, sm);
  const [pick, sheet] = useBedSheet(c, sm);

  const items = [];
  o.departures.forEach(a => items.push({
    k: 'd' + a.id, ic: 'out', tone: a.out < o.t ? 'bad' : 'warn',
    text: 'Check out ' + stayName(db, a) + ' · ' + unitPlace(db, a.room, a.bed),
    sub: (a.out < o.t ? 'Was due ' + fmtD(a.out) : 'Due today') + (Number(a.due) > 0 ? ' · owes ' + money(a.due) : ''),
    btn: ['Check out', () => checkOut(a), true],
    open: () => pick({ room: db.rooms.find(r => r.id === a.room) || { id: a.room, name: roomName(db, a.room), status: '' }, bed: a.bed, a, next: null }), openTip: 'Show guest details',
  }));
  o.arrivals.forEach(a => {
    const maint = (db.rooms.find(x => x.id === a.room) || {}).status === 'Maintenance';
    items.push({
      k: 'a' + a.id, ic: 'key', tone: a.in < o.t ? 'warn' : 'inf',
      text: 'Check in ' + stayName(db, a) + ' · ' + unitPlace(db, a.room, a.bed),
      sub: (a.in < o.t ? 'Expected ' + fmtD(a.in) : 'Arriving today') + ' · until ' + fmtD(a.out) + (maint ? ' · room closed for repairs (the admin reopens it)' : ''),
      btn: maint ? ['Repairs', go('maint')] : ['Check in', () => checkIn(a), true],
      open: () => pick({ room: db.rooms.find(r => r.id === a.room) || { id: a.room, name: roomName(db, a.room), status: '' }, bed: a.bed, a, next: null }), openTip: 'Show guest details',
    });
  });
  // Charges the admin approved from my requests that are still unpaid.
  const billIds = new Set((db.creq || []).filter(q => q.status === 'Approved' && q.by_id === me).map(q => q.bill));
  db.bills.filter(b => b.status === 'Unpaid' && billIds.has(b.id)).forEach(b => items.push({
    k: 'b' + b.id, ic: 'card', tone: 'inf', text: 'Collect ' + money(b.amt) + ' · ' + b.desc, sub: 'From ' + b.tenant + ' · approved by the admin',
    btn: ['Collect', () => { c.setSel({ billing: b.tenant, billingTid: b.tid || '' }); c.go('billing'); }],
  }));
  const dirty = db.rooms.filter(r => r.status === 'Cleaning');
  if (dirty.length) items.push({
    k: 'cl', n: dirty.length, ic: 'bed', tone: 'inf',
    text: plural(dirty.length, 'room needs', 'rooms need') + ' cleaning', sub: 'Tap a room when it is ready for guests',
    chips: dirty.map(r => [r.name, () => ask(sm, { title: 'Mark ' + r.name + ' Available?', note: 'Do this when the room is clean and ready for guests. The admin is notified.', cta: 'Mark Available' },
      () => act(c, 'PUT', '/rooms/' + r.id, { status: 'Available' }, r.name + ' is now Available · admin notified')), 'Mark ' + r.name + ' Available']),
    open: go('rooms'), openTip: 'Open Room Status',
  });
  const waitingInq = db.inq.filter(q => !q.ans_by && !q.spam).length;
  if (waitingInq) items.push({ k: 'iq', n: waitingInq, ic: 'msg', tone: 'inf', text: plural(waitingInq, 'guest inquiry', 'guest inquiries') + ' waiting for a reply',
    sub: 'Reply, then mark it answered', btn: ['Open', go('inq')] });
  // My requests the admin has not decided yet (just so the employee knows they are still open).
  const myWalk = db.res.filter(r => r.status === 'Pending' && r.src === 'walkin' && r.by_id === me).length;
  if (myWalk) items.push({ k: 'mw', n: myWalk, ic: 'clock', tone: 'inf', text: plural(myWalk, 'walk-in request') + ' waiting for the admin', sub: 'You are notified when it is decided', btn: ['View', go('allocation')] });
  const myReq = (db.creq || []).filter(q => q.status === 'Pending' && q.by_id === me).length;
  if (myReq) items.push({ k: 'mc', n: myReq, ic: 'clock', tone: 'inf', text: plural(myReq, 'charge request') + ' waiting for the admin', sub: 'You are notified when it is decided', btn: ['View', () => { c.setSel({ billingView: 'req' }); c.go('billing'); }] });

  const todayPaid = db.bills.filter(b => b.status === 'Paid' && paidOn(b) === o.t && mine(b));
  const cash = sum(todayPaid.filter(b => b.method !== 'GCash'), b => b.amt);
  const gcash = sum(todayPaid.filter(b => b.method === 'GCash'), b => b.amt);
  const days = last7(o.t).map(d => ({ d, v: sum(db.bills.filter(b => b.status === 'Paid' && paidOn(b) === d && mine(b)), b => b.amt) }));
  const lateOut = o.departures.filter(a => a.out < o.t).length;
  const lateIn = o.arrivals.filter(a => a.in < o.t).length;

  // The newest staff announcement from the last 3 days, as one line.
  const ann = [...db.ann].filter(a => a.aud !== 'Tenants' && a.date >= addDays(o.t, -3)).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];

  return html`<${Page} title="Dashboard" sub=${'Your shift for ' + fmtD(o.t) + ' · what needs you at the front desk'}>
    ${ann && html`<button type="button" className="card ann-line" onClick=${go('ann')}>
      <${Ic} n="mega" s=${18}/><span><b>${ann.title}</b> · ${ann.body}</span><span className="hint">${fmtD(ann.date)}</span>
    </button>`}
    <div className="grid stats dstats">
      <${Tile} l="In house" v=${o.inHouse + ' / ' + o.beds} bar=${o.pct} hint=${o.pct + '% of units checked in'} onClick=${jump('bedboard')} tip="Show the bed board"/>
      <${Tile} l="Arriving" v=${o.arrivals.length} warn=${lateIn > 0} hint=${lateIn ? lateIn + ' from earlier days' : 'Check-ins due today'} onClick=${go('allocation')} tip="Open Allocation"/>
      <${Tile} l="Leaving" v=${o.departures.length} warn=${lateOut > 0} hint=${lateOut ? lateOut + ' past their check-out date' : 'Check-outs due today'} onClick=${go('allocation')} tip="Open Allocation"/>
      <${Tile} l="I collected today" v=${money(cash + gcash)} hint=${plural(todayPaid.length, 'payment')} onClick=${go('billing')} tip="Open Billing"/>
    </div>
    <${Needs} title="Needs you" items=${items}/>
    <${RoomCards} c=${c} pick=${pick} report=${r => reportIssue(c, sm, { room: r.id })}/>
    <${DayBars} title="My collections, last 7 days" sub=${'Today: cash ' + money(cash) + ' · GCash ' + money(gcash) + ' (should match your drawer)'} days=${days} fmt=${money} empty="You have not recorded a payment in the last 7 days."
      onPick=${() => { c.setSel({ billingView: 'payments' }); c.go('billing'); }} pickTip="open your payments in Billing"/>
    ${sheet}${node}
  <//>`;
}

export default function Dashboard(c) {
  return c.role === 'admin' ? html`<${AdminDash} ...${c}/>` : html`<${EmployeeDash} ...${c}/>`;
}
