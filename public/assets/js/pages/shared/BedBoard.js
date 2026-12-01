// Bed board and occupancy calendar, shared by the admin and employee dashboards.
//   RoomCards: one card per room with its beds today (tap to act) and the next 7 nights (click to open the calendar).
//   StayCalendar: beds × days schedule with each stay as a bar; pick a date to list who stays that night.
// Both open BedSheet, which offers only the actions the signed-in role is allowed to do.
import { html, useState, useEffect } from '../../lib/react.js';
import { Badge, Ic, Btn, CollectDue, ask } from '../../components/index.js';
import { today, fmtD, money, addDays, nights } from '../../lib/format.js';
import { roomName, tenantName, unitCode, unitOf, unitPlace } from '../../lib/data.js';
import { act } from '../../lib/api.js';
import { reportIssue } from './ReportIssue.js';

const letters = n => Array.from({ length: Math.min(26, Number(n) || 0) }, (_, i) => String.fromCharCode(65 + i));
const who = (db, a) => a.tenant || tenantName(db, a.tid);
const first = s => String(s || '').split(' ')[0];
const weekday = d => new Date(d + 'T00:00:00').toLocaleDateString([], { weekday: 'short' });
const dayNum = d => Number(d.slice(8, 10));
// Exact days from a to b (can be 0, unlike nights() which is at least 1).
const diff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
// A guest still checked in occupies the bed until they actually leave, even past the planned date.
const stayEnd = (a, t) => (a.status === 'Checked In' && a.out <= t ? addDays(t, 1) : a.out);

// Check in / check out with the same confirmations as the Allocation page. sm = useModal() opener.
export function stayActions(c, sm) {
  const { db, role } = c;
  const adm = role === 'admin';
  const checkIn = a => {
    const r = db.rooms.find(x => x.id === a.room);
    if (r && r.status === 'Maintenance') return c.say('That room is under maintenance');
    return ask(sm, {
      title: 'Check in ' + who(db, a) + '?',
      note: unitPlace(db, a.room, a.bed) + ' · ' + fmtD(a.in) + ' → ' + fmtD(a.out) + '. ' + (adm ? 'Employees are' : 'The admin is') + ' notified.',
      cta: 'Check in',
    }, () => act(c, 'POST', '/allocs/' + a.id + '/checkin', {}, 'Checked in ' + who(db, a) + ' · ' + (adm ? 'employees' : 'admin') + ' notified'));
  };
  const checkOut = a => {
    const due = Number(a.due || 0);
    sm({
      title: 'Check out ' + who(db, a) + '?',
      note: unitPlace(db, a.room, a.bed) + '. ' + (due > 0
        ? 'This guest has not paid everything yet. Collect it first, or check out anyway' + (adm ? ' and collect later.' : ' (the admin is notified to collect it).')
        : 'The unit will be marked for cleaning once everyone in the room has left.'),
      extra: () => html`<${CollectDue} c=${c} tid=${a.tid} name=${who(db, a)} onGo=${() => sm(null)}/>`,
      cta: due > 0 ? 'Check out anyway' : 'Check out',
      onSave: async () => {
        const r = await act(c, 'POST', '/allocs/' + a.id + '/checkout', {}, x =>
          x && Number(x.due) > 0
            ? who(db, a) + ' checked out · unpaid ' + money(x.due) + (adm ? '' : ' (admin notified)')
            : 'Checked out ' + who(db, a));
        if (r) sm(null);
      },
    });
  };
  return { checkIn, checkOut };
}

// What a bed is doing today: { st: 'in'|'leaving'|'late'|'arriving'|'free', a: stay, next: next reservation }
function bedToday(db, room, bed, t) {
  const mine = db.allocs.filter(a => a.room === room.id && a.bed === bed);
  const cur = mine.find(a => a.status === 'Checked In');
  const next = mine.filter(a => a.status === 'Reserved').sort((x, y) => x.in.localeCompare(y.in))[0];
  if (cur) return { st: cur.out < t ? 'late' : cur.out === t ? 'leaving' : 'in', a: cur, next };
  if (next && next.in <= t) return { st: 'arriving', a: next, next: null };
  return { st: 'free', a: null, next };
}

const ST = {
  in: ['In house', '●'], leaving: ['Leaving today', '◂'], late: ['Past check-out', '!'], arriving: ['Arriving', '▸'], free: ['Free', '○'],
};

// The bed's details and its actions (one popup for the board and the calendar).
function BedSheet({ c, room, bed, a, next, onClose, sm }) {
  const { db, role } = c;
  const adm = role === 'admin';
  const { checkIn, checkOut } = stayActions(c, sm);
  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const t = today();
  const name = a ? who(db, a) : '';
  const due = a ? Number(a.due || 0) : 0;
  const goBilling = () => { onClose(); c.setSel({ billing: name, billingTid: (a && a.tid) || '' }); c.go('billing'); };
  const run = f => () => { onClose(); f(); };
  const setRoom = status => run(() => ask(sm, { title: 'Mark ' + room.name + ' ' + status + '?', note: 'Do this when the room is clean and ready for guests. ' + (adm ? 'Employees are' : 'The admin is') + ' notified.', cta: 'Mark ' + status },
    () => act(c, 'PUT', '/rooms/' + room.id, { status }, room.name + ' is now ' + status + ' · ' + (adm ? 'employees' : 'admin') + ' notified')))();

  const line = (l, v) => html`<div className="bs-line"><span>${l}</span><b>${v}</b></div>`;
  const btns = [];
  if (a && a.status === 'Reserved') {
    btns.push(html`<${Btn} key="ci" disabled=${room.status === 'Maintenance'} onClick=${run(() => checkIn(a))}>Check in<//>`);
  }
  if (a && a.status === 'Checked In') {
    btns.push(html`<${Btn} key="co" onClick=${run(() => checkOut(a))}>Check out<//>`);
    if (due > 0) btns.push(html`<${Btn} key="pay" c="ghost" onClick=${goBilling}>Collect ${money(due)}<//>`);
    btns.push(html`<${Btn} key="chg" c="ghost" onClick=${goBilling}>${adm ? 'Add charge' : 'Request a charge'}<//>`);
  }
  if (!a) {
    if (room.status === 'Cleaning') btns.push(html`<${Btn} key="av" onClick=${() => setRoom('Available')}>Mark room Available<//>`);
    if (room.status !== 'Maintenance') {
      btns.push(html`<${Btn} key="new" c=${room.status === 'Cleaning' ? 'ghost' : undefined} onClick=${run(() => c.go('allocation'))}>${adm ? 'New allocation' : 'Walk-in guest'}<//>`);
    }
  }
  if (a && a.status === 'Checked Out') btns.push(html`<${Btn} key="rc" c="ghost" onClick=${goBilling}>Bills & receipts<//>`);
  // Employees report a problem with this bed (or its room); the admin receives it (Break and Chill style).
  if (!adm) btns.push(html`<${Btn} key="rep" c="ghost" onClick=${run(() => reportIssue(c, sm, { room: room.id, bed }))}><${Ic} n="flag" s=${14}/> Report issue<//>`);

  return html`<div className="ov" onClick=${onClose}>
    <div className="modal bsheet" role="dialog" aria-modal="true" aria-label=${unitCode(room, bed) + ', ' + room.name} onClick=${e => e.stopPropagation()}>
      <div className="row" style=${{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div><h2 style=${{ margin: 0 }}>${unitCode(room, bed)} <span className="hint" style=${{ fontSize: 15, fontWeight: 500 }}>· ${room.name}</span></h2><div className="hint">${room.status !== 'Available' && room.status !== 'Occupied' ? 'Room: ' + room.status : 'Room is ' + room.status.toLowerCase()}</div></div>
        <button type="button" className="btn ghost" aria-label="Close" onClick=${onClose}><${Ic} n="x" s=${16}/></button>
      </div>
      ${a
        ? html`<div className="bs-body">
            ${line('Guest', name)}
            ${line('Stay', fmtD(a.in) + ' → ' + fmtD(a.out) + ' · ' + nights(a.in, a.out) + ' night' + (nights(a.in, a.out) === 1 ? '' : 's'))}
            ${line('Status', html`<${Badge} t=${a.status}/>${a.status === 'Checked In' && a.out < t ? html` <span className="badge bad">Past check-out</span>` : ''}`)}
            ${a.status !== 'Checked Out' && line('Still owes', due > 0 ? html`<span className="bad-t">${money(due)}</span>` : 'Nothing')}
            ${a.cin_at && line('Checked in by', a.cin_by || '–')}
          </div>`
        : html`<p className="note">${room.status === 'Maintenance' ? 'This room is under maintenance, so the unit cannot be used.' : 'This unit is free tonight.'}</p>`}
      ${next && html`<p className="hint">Next: <b>${who(db, next)}</b> from ${fmtD(next.in)}</p>`}
      <div className="row end" style=${{ flexWrap: 'wrap' }}>${btns}</div>
    </div>
  </div>`;
}

// One popup at a time for both the board and the calendar.
export function useBedSheet(c, sm) {
  const [open, setOpen] = useState(null); // { room, bed, a, next }
  const node = open && html`<${BedSheet} c=${c} sm=${sm} ...${open} onClose=${() => setOpen(null)}/>`;
  return [setOpen, node];
}

/* ---------- Room cards (dashboard) ----------------------------------- */

// One card per room: today's beds (tap one to act) and the next 7 nights (click one to open the calendar there).
// Replaces the separate bed board and 7-night strip, so each room is listed once.
export function RoomCards({ c, pick, report }) {
  const { db } = c;
  const t = today();
  const nightsAhead = Array.from({ length: 7 }, (_, i) => addDays(t, i));
  const stays = db.allocs.filter(a => a.status !== 'Cancelled' && a.status !== 'No-show');
  const counts = { in: 0, leaving: 0, late: 0, arriving: 0, free: 0 };
  const rooms = db.rooms.map(r => ({ r, beds: letters(r.beds).map(b => { const x = bedToday(db, r, b, t); counts[x.st]++; return { b, ...x }; }) }));
  const open = d => () => { c.setSel({ calendar: d }); c.go('calendar'); };
  const level = (n, of) => (!of || !n ? 0 : n >= of ? 3 : n / of >= 0.5 ? 2 : 1);

  return html`<div className="card rmc" id="bedboard">
    <div className="ch"><h2>Rooms · today</h2>
      <ul className="bb-legend" aria-label="Legend">
        ${Object.entries(ST).map(([k, [l, g]]) => html`<li key=${k}><span className=${'bb-sw ' + k} aria-hidden="true">${g}</span>${l} (${counts[k]})</li>`)}
      </ul>
      <button type="button" className="btn ghost rmc-cal" onClick=${open(t)}><${Ic} n="cal" s=${15}/> Open calendar</button>
    </div>
    <div className="rmc-grid">
      ${rooms.map(({ r, beds }) => {
        const taken = beds.filter(x => x.st !== 'free').length;
        const of = Number(r.beds || 0);
        return html`<section key=${r.id} className=${'rmc-card' + (r.status === 'Maintenance' ? ' blocked' : '')} aria-label=${r.name}>
          <header>
            <strong title=${r.name}>${r.name}</strong>
            ${r.status !== 'Available' && r.status !== 'Occupied' && html`<${Badge} t=${r.status}/>`}
            <span className="rmc-free">${of - taken} of ${of} free</span>
            ${report && html`<button type="button" className="rmc-rep" onClick=${() => report(r)} title=${'Report an issue in ' + r.name} aria-label=${'Report an issue in ' + r.name}><${Ic} n="flag" s=${14}/></button>`}
          </header>
          <div className="bb-beds">
            ${beds.map(x => html`<button type="button" key=${x.b} className=${'bb-bed ' + x.st}
              title=${unitCode(r, x.b) + ' · ' + ST[x.st][0] + (x.a ? ' · ' + who(db, x.a) : '') + ' · tap for details'}
              onClick=${() => pick({ room: r, bed: x.b, a: x.a, next: x.next })}>
              <span className="bb-l">${unitCode(r, x.b)}<i aria-hidden="true">${ST[x.st][1]}</i></span>
              ${x.a && html`<span className="bb-n">${first(who(db, x.a))}</span>`}
            </button>`)}
          </div>
          <div className="rmc-week">
            <span className="rmc-wl">Next 7 nights</span>
            <div className="rmc-nights">
              ${nightsAhead.map(d => {
                const n = onNight(stays, d, t).filter(a => a.room === r.id).length;
                const label = r.name + ', ' + fmtD(d) + ': ' + n + ' of ' + of + ' units taken. Open the calendar';
                return html`<button type="button" key=${d} className=${'rmc-n l' + level(n, of) + (d === t ? ' today' : '')}
                  title=${label} aria-label=${label} onClick=${open(d)}>
                  <b>${n}</b><small>${d === t ? 'Tn' : weekday(d).slice(0, 2)}</small>
                </button>`;
              })}
            </div>
          </div>
        </section>`;
      })}
    </div>
  </div>`;
}

/* ---------- Occupancy calendar (the Occupancy Calendar page) --------- */

const STAY_TONE = { Reserved: 'res', 'Checked In': 'in', 'Checked Out': 'out' };
const SPANS = [[7, '1 week'], [14, '2 weeks'], [30, '30 days']];
const short = d => fmtD(d).replace(/,? \d{4}$/, '');

// Stays that hold a bed on night d (reserved, in house, or already checked out).
const onNight = (stays, d, t) => stays.filter(a => a.in <= d && d < stayEnd(a, t));

export function StayCalendar({ c, pick, initial }) {
  const { db } = c;
  const t = today();
  const first0 = initial || t;
  const [span, setSpan] = useState(14);
  const [start, setStart] = useState(() => addDays(first0, -3));
  const [sel, setSel] = useState(first0);
  const [roomF, setRoomF] = useState('');
  const [q, setQ] = useState('');
  const days = Array.from({ length: span }, (_, i) => addDays(start, i));
  const endEx = addDays(start, span);
  const stays = db.allocs.filter(a => a.status !== 'Cancelled' && a.status !== 'No-show');
  const rooms = db.rooms.filter(r => !roomF || r.id === roomF);
  const needle = q.trim().toLowerCase();
  const hit = a => !needle || who(db, a).toLowerCase().includes(needle);
  const step = span === 30 ? 30 : 7;
  const shift = n => { const s = addDays(start, n); setStart(s); if (sel < s || sel >= addDays(s, span)) setSel(s); };
  const jump = d => { if (!d) return; setSel(d); setStart(addDays(d, -3)); };
  const changeSpan = n => { setSpan(n); if (sel >= addDays(start, n)) setStart(addDays(sel, -3)); };

  // The picked night: who stays, who arrives, who leaves.
  const inRooms = a => rooms.some(r => r.id === a.room);
  const on = onNight(stays, sel, t).filter(inRooms)
    .sort((x, y) => roomName(db, x.room).localeCompare(roomName(db, y.room)) || String(x.bed).localeCompare(String(y.bed)));
  const arriving = stays.filter(a => a.in === sel && inRooms(a)).length;
  const leaving = stays.filter(a => a.out === sel && a.status !== 'Reserved' && inRooms(a)).length;
  const bedsIn = rooms.reduce((s, r) => s + Number(r.beds || 0), 0);
  const colW = span === 30 ? 30 : 38;
  const cols = { gridTemplateColumns: '104px repeat(' + span + ', minmax(' + colW + 'px, 1fr))' };

  return html`<div className=${'card scal' + (span === 30 ? ' wide' : '')}>
    <div className="scal-tools">
      <div className="tabs scal-span" role="group" aria-label="How many days">
        ${SPANS.map(([n, l]) => html`<button key=${n} type="button" aria-pressed=${span === n} onClick=${() => changeSpan(n)}>${l}</button>`)}
      </div>
      <select className="scal-room" aria-label="Room" value=${roomF} onChange=${e => setRoomF(e.target.value)}>
        <option value="">All rooms</option>
        ${db.rooms.map(r => html`<option key=${r.id} value=${r.id}>${r.name}</option>`)}
      </select>
      <input type="search" className="scal-q" aria-label="Find a guest" placeholder="Find a guest…" value=${q} onChange=${e => setQ(e.target.value)}/>
      <div className="row scal-nav">
        <button type="button" className="btn ghost" aria-label=${'Back ' + step + ' days'} title=${'Back ' + step + ' days'} onClick=${() => shift(-step)}>‹</button>
        <button type="button" className="btn ghost" onClick=${() => jump(t)}>Today</button>
        <button type="button" className="btn ghost" aria-label=${'Forward ' + step + ' days'} title=${'Forward ' + step + ' days'} onClick=${() => shift(step)}>›</button>
        <input type="date" className="scal-date" aria-label="Go to date" title="Go to date" value=${sel} onChange=${e => jump(e.target.value)}/>
      </div>
    </div>
    <ul className="bb-legend scal-legend" aria-label="Legend">
      <li><span className="sc-sw res"></span>Reserved</li><li><span className="sc-sw in"></span>Checked in</li>
      <li><span className="sc-sw out"></span>Checked out</li><li><span className="sc-sw in late"></span>Past check-out</li>
      <li className="hint">Click a day to see who stays that night · click a bar for the guest</li>
    </ul>
    <div className="scal-wrap">
      <div className="scal-grid" style=${{ minWidth: 104 + span * colW + 'px' }}>
        <div className="sc-row sc-head" style=${cols}>
          <span className="sc-lab">${short(start)} – ${short(addDays(start, span - 1))}</span>
          ${days.map(d => html`<button type="button" key=${d} className=${'sc-day' + (d === t ? ' today' : '') + (d === sel ? ' sel' : '')}
            aria-pressed=${d === sel} onClick=${() => setSel(d)} title=${'Show who stays on ' + fmtD(d)}>
            <small>${weekday(d).slice(0, span === 30 ? 2 : 3)}</small><b>${dayNum(d)}</b></button>`)}
        </div>
        ${rooms.map(r => html`<div key=${r.id} className="sc-room">
          <div className="sc-row sc-rname" style=${cols}><span className="sc-lab">${r.name}${r.status === 'Maintenance' || r.status === 'Cleaning' ? ' · ' + r.status : ''}</span></div>
          ${letters(r.beds).map(b => html`<div key=${b} className="sc-row" style=${cols}>
            <span className="sc-lab sc-bed mono">${unitCode(r, b)}</span>
            ${days.map((d, i) => html`<span key=${d} className=${'sc-cell' + (d === sel ? ' sel' : '') + (d === t ? ' today' : '')} style=${{ gridColumn: i + 2 }}></span>`)}
            ${stays.filter(a => a.room === r.id && a.bed === b && a.in < endEx && stayEnd(a, t) > start).map(a => {
              const s = a.in > start ? a.in : start;
              const e = stayEnd(a, t) < endEx ? stayEnd(a, t) : endEx;
              const from = diff(start, s), len = Math.max(1, diff(s, e));
              const late = a.status === 'Checked In' && a.out < t;
              const label = who(db, a);
              return html`<button type="button" key=${a.id}
                className=${'sc-bar ' + STAY_TONE[a.status] + (late ? ' late' : '') + (a.in < start ? ' cut-l' : '') + (stayEnd(a, t) > endEx ? ' cut-r' : '') + (hit(a) ? '' : ' dim')}
                style=${{ gridColumn: (from + 2) + ' / span ' + len }}
                title=${label + ' · ' + fmtD(a.in) + ' → ' + fmtD(a.out) + ' · ' + a.status + (late ? ' (past check-out)' : '')}
                onClick=${() => pick({ room: r, bed: b, a, next: null })}>${len >= 2 ? label : first(label)}</button>`;
            })}
          </div>`)}
        </div>`)}
      </div>
    </div>
    <div className="scal-on">
      <h3>${fmtD(sel)}${sel === t ? ' (tonight)' : ''}</h3>
      <ul className="scal-sum">
        <li><b>${on.length}</b> of ${bedsIn} units taken</li>
        <li><b>${bedsIn - on.length}</b> free</li>
        <li><b>${arriving}</b> arriving</li>
        <li><b>${leaving}</b> leaving</li>
      </ul>
      ${on.length
        ? html`<ul className="scal-who">${on.map(a => html`<li key=${a.id}><button type="button" className=${hit(a) ? '' : 'dim'}
            onClick=${() => pick({ room: db.rooms.find(r => r.id === a.room) || { id: a.room, name: roomName(db, a.room), status: '' }, bed: a.bed, a, next: null })}>
            <span className=${'sc-sw ' + STAY_TONE[a.status]}></span><b>${who(db, a)}</b><span className="hint">${unitPlace(db, a.room, a.bed)} · ${a.status}</span>
          </button></li>`)}</ul>`
        : html`<p className="note">No one is booked for that night.</p>`}
    </div>
  </div>`;
}
