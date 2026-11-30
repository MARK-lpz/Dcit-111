// Allocation (both roles), as a front desk day view:
//  - Toolbar: today's date, search, New allocation (admin) / Walk-in guest (employee).
//  - Three columns: Arriving (reserved stays due today or overdue → Check in), In house (→ Check out, with
//    leaving-today and past-check-out flags), Requests waiting (online reservations + walk-in requests).
//  - All stays below: Upcoming, In house, Checked out, Cancelled, All, and the request history.
import { html, useState, useEffect } from '../../lib/react.js';
import { Badge, Ic, Page, Tbl, Btn, useModal, usePage, CollectDue, ask } from '../../components/index.js';
import { money, fmtD, fmtDT, nights, today, dd, addDays } from '../../lib/format.js';
import { roomName, tenantName, activeStay, stayAmount, resStay, resBeds, unitCode, unitOf, unitPlace } from '../../lib/data.js';
import { act } from '../../lib/api.js';

const letters = n => Array.from({ length: Math.min(26, n) }, (_, i) => String.fromCharCode(65 + i));

// Free bed letters of a room = all letters minus the beds of active stays.
const freeLetters = (db, room) => {
  if (!room) return [];
  const taken = new Set(db.allocs.filter(a => a.room === room.id && activeStay(a)).map(a => a.bed));
  return letters(room.beds).filter(b => !taken.has(b));
};
const roomFree = (db, r) => r.free ?? freeLetters(db, r).length;

// Admin-only "New allocation" dialog. Bed choices depend on the chosen room and the
// estimate depends on all fields, so this is a small custom form instead of the generic Form.
function NewAllocation({ c, onClose }) {
  const { db } = c;
  const [v, setV] = useState({ tid: '', room: '', bed: '', in: today(), out: dd(1) });
  const [busy, setBusy] = useState(false);
  const set = (k, x) => setV(o => ({ ...o, [k]: x }));

  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const rooms = db.rooms.filter(r => r.status !== 'Maintenance' && roomFree(db, r) > 0);
  const tenants = [...db.tenants].sort((a, b) => a.name.localeCompare(b.name));
  const room = rooms.find(r => r.id === v.room);
  const beds = freeLetters(db, room);
  const datesOk = v.in && v.out && v.out > v.in;
  const n = datesOk ? nights(v.in, v.out) : 0;
  const amt = room && datesOk ? stayAmount(room, v.in, v.out) : 0;
  const monthly = room && +room.mrate > 0 && n >= 30;
  const busyTenant = v.tid && db.allocs.some(a => a.tid === v.tid && activeStay(a));

  const submit = async e => {
    e.preventDefault();
    if (!datesOk) return c.say('Check-out must be after check-in');
    setBusy(true);
    const body = { tid: v.tid, room: v.room, in: v.in, out: v.out };
    if (v.bed) body.bed = v.bed;
    const r = await act(c, 'POST', '/allocs', body,
      'Allocated ' + tenantName(db, v.tid) + ' to ' + (room ? room.name : 'room') + ' · bill created, employees notified');
    setBusy(false);
    if (r) onClose();
  };

  return html`<div className="ov" onClick=${onClose}>
    <form className="modal" role="dialog" aria-modal="true" aria-label="New allocation" onClick=${e => e.stopPropagation()} onSubmit=${submit}>
      <h2>New allocation</h2>
      ${!tenants.length && html`<p className="err">There are no tenants yet. Add the guest in Tenant Records first.</p>`}
      ${!rooms.length && html`<p className="err">No room has a free bed right now (rooms under maintenance are not listed).</p>`}
      <label>Tenant
        <select required value=${v.tid} onChange=${e => set('tid', e.target.value)}>
          <option value="">Select…</option>
          ${tenants.map(t => html`<option key=${t.id} value=${t.id}>${t.name}${t.phone ? ' · ' + t.phone : ''}</option>`)}
        </select>
      </label>
      ${busyTenant && html`<p style=${{ color: 'var(--warn)', fontSize: 13, marginTop: -6 }}>This tenant already has an active stay.</p>`}
      <label>Room
        <select required value=${v.room} onChange=${e => setV(o => ({ ...o, room: e.target.value, bed: '' }))}>
          <option value="">Select…</option>
          ${rooms.map(r => html`<option key=${r.id} value=${r.id}>${r.name} (${roomFree(db, r)} free · ${money(r.rate)}/night)</option>`)}
        </select>
      </label>
      <label>Unit
        <select value=${v.bed} disabled=${!room} onChange=${e => set('bed', e.target.value)}>
          <option value="">${room ? 'First free unit' : 'Choose a room first'}</option>
          ${beds.map(b => html`<option key=${b} value=${b}>${unitCode(room, b)}</option>`)}
        </select>
      </label>
      <div className="grid two" style=${{ gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
        <label>Check-in date
          <input type="date" required value=${v.in} onChange=${e => {
            const x = e.target.value;
            setV(o => ({ ...o, in: x, out: o.out && o.out > x ? o.out : (x ? addDays(x, 1) : o.out) }));
          }}/>
        </label>
        <label>Check-out date
          <input type="date" required min=${v.in ? addDays(v.in, 1) : undefined} value=${v.out} onChange=${e => set('out', e.target.value)}/>
        </label>
      </div>
      <div className="card" style=${{ background: 'var(--pri2)', borderColor: 'transparent', marginBottom: 12 }} aria-live="polite">
        ${room && datesOk ? html`<div>
          <div style=${{ fontSize: 12, color: 'var(--mut)', textTransform: 'uppercase', letterSpacing: '.08em' }}>Estimated bill</div>
          <div className="price mono">${money(amt)}</div>
          <div style=${{ fontSize: 13, color: 'var(--mut)' }}>
            ${n} night${n > 1 ? 's' : ''} in ${room.name}
            ${monthly
              ? ' · ' + Math.floor(n / 30) + ' × ' + money(room.mrate) + ' monthly' + (n % 30
                ? ((n % 30) * room.rate >= room.mrate ? ' + ' + (n % 30) + ' nights at the monthly cap ' + money(room.mrate) : ' + ' + (n % 30) + ' × ' + money(room.rate))
                : '')
              : ' × ' + money(room.rate)}
          </div>
          <div style=${{ fontSize: 12, color: 'var(--mut)', marginTop: 4 }}>The bill is created automatically and appears in Billing & Payments.</div>
        </div>`
        : html`<div style=${{ fontSize: 13, color: datesOk ? 'var(--mut)' : 'var(--bad)' }}>${datesOk ? 'Choose a room to see the estimate.' : 'Check-out must be after check-in.'}</div>`}
      </div>
      <div className="row end">
        <button type="button" className="btn ghost" onClick=${onClose}>Cancel</button>
        <button className="btn" disabled=${busy || !rooms.length || !tenants.length}>${busy ? 'Saving…' : 'Allocate'}</button>
      </div>
    </form>
  </div>`;
}

export default function Allocation(c) {
  const { db, role } = c;
  const adm = role === 'admin';
  const [sm, node] = useModal();
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState('');
  useEffect(() => {
    if (!menu) return undefined;
    const close = e => { if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.uc-menu, .uc-more')) setMenu(''); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);
  const [creating, setCreating] = useState(false);
  const t = today();

  const room = id => db.rooms.find(r => r.id === id);
  const underMaint = a => (room(a.room) || {}).status === 'Maintenance';
  const who = a => a.tenant || tenantName(db, a.tid);

  // --- actions -------------------------------------------------------------
  const checkIn = a => ask(sm, {
    title: 'Check in ' + who(a) + '?',
    note: unitPlace(db, a.room, a.bed) + ' · ' + fmtD(a.in) + ' → ' + fmtD(a.out) + '. ' + (adm ? 'Employees are' : 'The admin is') + ' notified.',
    cta: 'Check in',
  }, () => act(c, 'POST', '/allocs/' + a.id + '/checkin', {}, 'Checked in ' + who(a) + ' · ' + (adm ? 'employees' : 'admin') + ' notified'));

  const checkOut = a => {
    const due = +a.due || 0;
    let note = 'The unit will be freed and the room set to Cleaning if no other guest remains.';
    if (due > 0) {
      note = who(a) + ' has not paid everything yet. Collect it first, or check out anyway'
        + (adm ? ' and collect later.' : ' (the admin is notified to collect it).');
    }
    sm({
      title: 'Check out ' + who(a) + '?',
      note,
      extra: () => html`<${CollectDue} c=${c} tid=${a.tid} name=${who(a)} onGo=${() => sm(null)}/>`,
      cta: due > 0 ? 'Check out anyway' : 'Check out',
      onSave: async () => {
        sm(null);
        const r = await act(c, 'POST', '/allocs/' + a.id + '/checkout', {});
        if (!r) return;
        const left = +r.due || 0;
        if (left > 0) c.say('Checked out ' + who(a) + ' · unpaid ' + money(left) + ' — see Billing');
        else c.say('Checked out ' + who(a) + ' · ' + (adm ? 'employees' : 'admin') + ' notified');
      },
    });
  };

  const cancel = a => sm({
    title: 'Cancel the stay of ' + who(a) + '?',
    note: 'The reservation is marked Cancelled, the unit is freed and its unpaid stay bill is removed. Employees are notified.',
    cta: 'Cancel stay',
    danger: true,
    onSave: () => {
      sm(null);
      act(c, 'POST', '/allocs/' + a.id + '/cancel', {}, 'Stay cancelled');
    },
  });

  const remove = a => sm({
    title: 'Remove this allocation?',
    note: 'The record of ' + who(a) + ' in ' + roomName(db, a.room) + ' will be deleted.'
      + (a.status === 'Reserved' ? ' Its unpaid stay bill is deleted too.' : ' Bills stay in Billing & Payments.'),
    cta: 'Delete',
    onSave: () => {
      sm(null);
      act(c, 'DELETE', '/allocs/' + a.id, undefined, 'Allocation removed');
    },
  });

  const resRoom = r => room(r.room);
  const resBlocked = r => {
    const rm = resRoom(r);
    if (!rm) return 'Room no longer exists';
    if (rm.status === 'Maintenance') return 'Room is under maintenance';
    if (roomFree(db, rm) <= 0) return 'Room is full';
    if (roomFree(db, rm) < resBeds(r)) return 'Only ' + roomFree(db, rm) + ' unit(s) free; the guest asked for ' + resBeds(r);
    return '';
  };
  const decide = (r, status) => {
    if (status === 'Approved') {
      ask(sm, {
        title: 'Approve ' + (r.src === 'walkin' ? 'walk-in request ' : 'reservation ') + r.ref + '?',
        note: r.name + ' · ' + roomName(db, r.room) + ' · ' + resStay(r) + '. This creates the stay and its bill' + (r.src === 'walkin' ? ', and ' + r.by + ' is notified.' : '. The guest sees "Approved" on the guest page.'),
        cta: 'Approve',
      }, () => act(c, 'PUT', '/res/' + r.ref, { status }, 'Approved ' + r.ref + ' · stay and bill created, employees notified'));
      return;
    }
    const walk = r.src === 'walkin';
    sm({
      title: 'Decline ' + (walk ? 'walk-in request ' : 'reservation ') + r.ref + '?',
      note: walk
        ? r.by + ' is notified with your reason, so they can tell ' + r.name + ' at the front desk.'
        : r.name + ' will see "Declined" when they check ' + r.ref + ' on the guest page.',
      fields: [{ k: 'reason', l: 'Reason (optional)', opt: 1, ph: walk ? 'e.g. Room 2 is being repainted; offer Room 4' : 'e.g. Those dates are full' }],
      cta: 'Decline',
      danger: true,
      onSave: v => {
        sm(null);
        act(c, 'PUT', '/res/' + r.ref, { status, reason: String((v && v.reason) || '').trim() }, 'Declined ' + r.ref + (walk ? ' · ' + r.by + ' notified' : ''));
      },
    });
  };

  // Employee: a guest walks in. The admin approves it like an online reservation (bed + bill), then the employee checks them in.
  const bookable = db.rooms.filter(r => r.status !== 'Maintenance' && roomFree(db, r) > 0);
  const walkIn = () => sm({
    title: 'Walk-in guest',
    note: 'Sends a request to the admin. Once approved, the stay and its bill are created and you can check the guest in.',
    fields: [
      { k: 'name', l: 'Guest name', auto: 'off' },
      { k: 'contact', l: 'Phone or email', ph: '0917 123 4567' },
      { k: 'room', l: 'Room', t: 'select', o: bookable.map(r => [r.id, r.name + ' (' + roomFree(db, r) + ' free · ' + money(r.rate) + '/night)']) },
      { k: 'beds', l: 'Beds', t: 'number', min: 1, max: 26, step: 1 },
      { k: 'date', l: 'Check-in', t: 'date', min: today() },
      { k: 'out', l: 'Check-out', t: 'date', min: addDays(today(), 1) },
      { k: 'note', l: 'Note for the admin (optional)', t: 'textarea', opt: 1, ph: 'e.g. Paying cash on arrival, needs a lower bunk' },
    ],
    init: { beds: 1, date: today(), out: dd(1) },
    extra: v => {
      const rm = bookable.find(r => r.id === v.room);
      const ok = v.date && v.out && v.out > v.date;
      if (!rm || !ok) return html`<p className="hint" style=${{ marginTop: -4 }}>${ok ? 'Choose a room to see the estimate.' : 'Check-out must be after check-in.'}</p>`;
      const n = Math.max(1, Math.floor(+v.beds || 1));
      const free = roomFree(db, rm);
      return html`<div className="card" style=${{ background: 'var(--pri2)', borderColor: 'transparent', marginBottom: 12 }}>
        <div className="row" style=${{ justifyContent: 'space-between' }}><span style=${{ color: 'var(--mut)', fontSize: 13 }}>Estimated bill</span>
          <b className="mono">${money(stayAmount(rm, v.date, v.out) * n)}</b></div>
        <div className="hint">${nights(v.date, v.out)} night(s) in ${rm.name}${n > 1 ? ' × ' + n + ' beds' : ''}</div>
        ${n > free && html`<div style=${{ color: 'var(--bad)', fontSize: 13 }}>Only ${free} bed(s) free in this room.</div>`}
      </div>`;
    },
    cta: 'Send to admin',
    onSave: async v => {
      if (!(v.out > v.date)) return c.say('Check-out must be after check-in');
      const body = { name: String(v.name || '').trim(), contact: String(v.contact || '').trim(), room: v.room, beds: String(Math.max(1, Math.floor(+v.beds || 1))),
        date: v.date, out: v.out, note: String(v.note || '').trim() };
      const r = await act(c, 'POST', '/res', body, 'Walk-in request sent · the admin is notified');
      if (r) sm(null);
    },
  });

  // --- data ----------------------------------------------------------------
  const needle = q.trim().toLowerCase();
  const match = (...xs) => !needle || xs.some(x => String(x || '').toLowerCase().includes(needle));
  const stayMatch = a => match(who(a), roomName(db, a.room), unitOf(db, a.room, a.bed));
  const resMatch = r => match(r.name, r.contact, r.ref, roomName(db, r.room), r.by);
  const daysLate = d => Math.round((Date.parse(t) - Date.parse(d)) / 864e5);
  const byIn = (a, b) => a.in.localeCompare(b.in) || who(a).localeCompare(who(b));
  const order = { Pending: 0, Approved: 1, Declined: 2 };

  // Every tab: [key, label, rows, kind]. "Arriving" = reserved and due today or overdue; "Upcoming" = later.
  const GROUPS = [
    ['arr', 'Arriving', db.allocs.filter(a => a.status === 'Reserved' && a.in <= t).sort(byIn), 'stay'],
    ['in', 'In house', db.allocs.filter(a => a.status === 'Checked In').sort((a, b) => String(a.out).localeCompare(String(b.out)) || who(a).localeCompare(who(b))), 'stay'],
    ['req', 'Requests', db.res.filter(r => r.status === 'Pending').sort((a, b) => String(a.date).localeCompare(String(b.date))), 'req'],
    ['up', 'Upcoming', db.allocs.filter(a => a.status === 'Reserved' && a.in > t).sort(byIn), 'stay'],
    ['out', 'Checked out', db.allocs.filter(a => a.status === 'Checked Out').sort((a, b) => String(b.cout_at || b.out).localeCompare(String(a.cout_at || a.out))), 'stay'],
    ['can', 'Cancelled', db.allocs.filter(a => a.status === 'Cancelled').sort((a, b) => b.in.localeCompare(a.in)), 'stay'],
    ['all', 'All stays', [...db.allocs].sort((a, b) => b.in.localeCompare(a.in)), 'stay'],
    ['hist', 'Request history', db.res.filter(r => r.status !== 'Pending').sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || String(b.date).localeCompare(String(a.date))), 'req'],
  ];
  const WORK = ['arr', 'in', 'req']; // tabs with something to do today; shown with their count
  const n = k => GROUPS.find(g => g[0] === k)[2].length;
  const pending = n('req');
  // Open on the tab that needs attention first.
  const [tab, setTabK] = useState(() => (adm && pending ? 'req' : n('arr') ? 'arr' : 'in'));
  const [kTab, , rowsAll, kind] = GROUPS.find(g => g[0] === tab) || GROUPS[0];
  const rows = rowsAll.filter(x => (kind === 'req' ? resMatch(x) : stayMatch(x)));
  const pg = usePage(rows.length, { reset: tab + '|' + q });
  const nextArrival = GROUPS[3][2][0];
  const leaving = GROUPS[1][2].filter(a => a.out <= t).length;

  const timing = a => {
    if (a.status === 'Reserved') {
      if (a.in < t) return html`<span className="badge bad">Overdue ${daysLate(a.in)} day${daysLate(a.in) === 1 ? '' : 's'}</span>`;
      if (a.in === t) return html`<span className="badge warn">Arrives today</span>`;
    }
    if (a.status === 'Checked In') {
      if (a.out < t) return html`<span className="badge bad">Past check-out</span>`;
      if (a.out === t) return html`<span className="badge warn">Leaves today</span>`;
    }
    return null;
  };
  // "Nov 21" for this year, "Jan 3, 2027" otherwise: keeps each row on one line.
  const sd = d => fmtD(d).replace(', ' + t.slice(0, 4), '');
  const nightsTxt = a => nights(a.in, a.out) + ' night' + (nights(a.in, a.out) === 1 ? '' : 's');
  // Admin extras for a stay (⋯ menu).
  const extras = a => (adm && a.status === 'Reserved' ? [['Cancel stay', () => cancel(a)], ['Remove record', () => remove(a)]]
    : adm && a.status !== 'Checked In' ? [['Remove record', () => remove(a)]] : []);
  const main = a => {
    const maint = underMaint(a);
    if (a.status === 'Reserved') return html`<${Btn} disabled=${maint} title=${maint ? 'Room is under maintenance' : undefined} onClick=${() => checkIn(a)}><${Ic} n="key" s=${14}/> Check in<//>`;
    if (a.status === 'Checked In') return html`<${Btn} onClick=${() => checkOut(a)}><${Ic} n="out" s=${14}/> Check out<//>`;
    return null;
  };
  const More = (id, items, label) => items.length > 0 && html`<span className="al-more">
    <button type="button" className="uc-more mt-more" aria-label=${label} aria-haspopup="menu" aria-expanded=${menu === id}
      onClick=${() => setMenu(menu === id ? '' : id)}><${Ic} n="more" s=${16}/></button>
    ${menu === id && html`<div className="uc-menu al-menu" role="menu">
      ${items.map(([l, fn]) => html`<button type="button" role="menuitem" key=${l} className="bad" onClick=${() => { setMenu(''); fn(); }}>${l}</button>`)}
    </div>`}
  </span>`;

  // --- one-line rows --------------------------------------------------------
  const StayRow = (a, i) => {
    // Who checked them in/out: a short tag for guests who left, a tooltip on the row otherwise (keeps rows to one line).
    const desk = a.status === 'Checked Out' ? 'Left ' + sd(String(a.cout_at || a.out).slice(0, 10)) + (a.cout_by ? ' · ' + a.cout_by : '') : '';
    const tip = [a.cin_at && 'Checked in ' + fmtDT(a.cin_at) + (a.cin_by ? ' by ' + a.cin_by : ''),
      a.cout_at && 'Checked out ' + fmtDT(a.cout_at) + (a.cout_by ? ' by ' + a.cout_by : '')].filter(Boolean).join(' · ');
    return html`<li key=${a.id} className=${'al-row' + (pg.node && !pg.on(i) ? ' pg-off' : '')} title=${tip || undefined}>
      <span className="al-who"><b>${who(a)}</b>${tab === 'all' && html` <${Badge} t=${a.status}/>`}</span>
      <span className="al-room" title=${unitPlace(db, a.room, a.bed)}><b className="mono">${unitOf(db, a.room, a.bed)}</b> · ${roomName(db, a.room)}${underMaint(a) && activeStay(a) ? html` <span className="mt-closed">Room closed</span>` : ''}</span>
      <span className="al-dates">${sd(a.in)} → ${sd(a.out)}<span className="hint"> · ${nightsTxt(a)}</span></span>
      <span className="al-tags">${timing(a)}${activeStay(a) && +a.due > 0 && html`<span className="mt-closed">Owes ${money(a.due)}</span>`}${desk && html`<span className="hint">${desk}</span>`}</span>
      <span className="al-act">${main(a)}${More('m' + a.id, extras(a), 'More for ' + who(a))}</span>
    </li>`;
  };
  const ReqRow = (r, i) => {
    const why = adm && r.status === 'Pending' ? resBlocked(r) : '';
    return html`<li key=${r.ref} className=${'al-row' + (pg.node && !pg.on(i) ? ' pg-off' : '')}>
      <span className="al-who"><b>${r.name}</b><span className="hint">${r.contact || 'no contact'}</span></span>
      <span className="al-room">${roomName(db, r.room)}<span className="hint mono"> · ${r.ref}</span></span>
      <span className="al-dates">${resStay(r)}</span>
      <span className="al-tags">
        ${r.src === 'walkin' ? html`<${Badge} t="Walk-in"/><span className="hint">by ${r.by}</span>` : html`<span className="hint">Online</span>`}
        ${r.status !== 'Pending' && html`<${Badge} t=${r.status}/>${r.decided_by && html`<span className="hint">by ${r.decided_by}</span>`}`}
        ${(r.reason || r.note) && html`<span className="res-note al-note" title=${r.reason || r.note}>${r.reason || '“' + r.note + '”'}</span>`}
        ${why && html`<span className="al-why">${why}</span>`}
      </span>
      <span className="al-act">${r.status === 'Pending' && (adm
        ? html`<${Btn} disabled=${!!why} title=${why || undefined} onClick=${() => decide(r, 'Approved')}><${Ic} n="check" s=${14}/> Approve<//>
          <${Btn} c="ghost" onClick=${() => decide(r, 'Declined')}>Decline<//>`
        : html`<span className="hint">Waiting for the admin</span>`)}</span>
    </li>`;
  };

  const empty = needle ? 'Nothing matches your search.'
    : tab === 'arr' ? (nextArrival ? 'No one is due today. Next: ' + who(nextArrival) + ' on ' + fmtD(nextArrival.in) + '.' : 'No one is due today.')
    : tab === 'in' ? 'No guests are checked in.'
    : tab === 'req' ? (adm ? 'Nothing to approve.' : 'No requests waiting for the admin.')
    : 'Nothing here yet.';
  const todayTxt = new Date(t + 'T00:00').toLocaleDateString('en-PH', { weekday: 'long', month: 'short', day: 'numeric' });

  return html`<${Page} title="Allocation">
    <div className="card uc-bar">
      <span className="al-day"><span className="tn-l">Today</span><b>${todayTxt}</b>
        <span className="hint">${n('arr')} arriving · ${n('in')} in house${leaving ? ' (' + leaving + ' leaving)' : ''} · ${pending} request${pending === 1 ? '' : 's'}</span></span>
      <label className="ib-search uc-q"><${Ic} n="search" s=${15}/>
        <input type="search" placeholder="Search guest, room or ref no." aria-label="Search stays and requests" value=${q} onInput=${e => setQ(e.target.value)}/></label>
      ${adm
        ? html`<${Btn} onClick=${() => setCreating(true)}><${Ic} n="plus" s=${16}/> New allocation<//>`
        : html`<${Btn} onClick=${walkIn}><${Ic} n="plus" s=${16}/> Walk-in guest<//>`}
    </div>

    <div className="card al-card">
      <div className="lg-chips al-tabs" role="tablist" aria-label="Show">
        ${GROUPS.map(([k, l]) => html`<button type="button" role="tab" key=${k} aria-selected=${tab === k} aria-pressed=${tab === k}
          className=${WORK.includes(k) ? 'work' : ''} onClick=${() => setTabK(k)}>${l} <span>${n(k)}</span></button>`)}
      </div>
      <p className="hint al-help">${{
        arr: 'Reserved guests due today or overdue. Check them in when they arrive.',
        in: 'Guests staying now, leaving soonest first. Check out collects anything still unpaid.',
        req: adm ? 'Online reservations and walk-in requests. Approving creates the stay and its bill.' : 'Your walk-in requests and online reservations waiting for the admin.',
        up: 'Reserved stays that start after today.',
        out: 'Guests who have left, most recent first.',
        can: 'Cancelled stays.',
        all: 'Every stay, newest first.',
        hist: 'Requests the admin approved or declined, with the reason.',
      }[kTab]}</p>
      ${rows.length
        ? html`<ol className="al-rows">${rows.map((x, i) => (kind === 'req' ? ReqRow(x, i) : StayRow(x, i)))}</ol>${pg.node}`
        : html`<p className="mt-empty hint">${empty}</p>`}
    </div>
    ${creating && html`<${NewAllocation} c=${c} onClose=${() => setCreating(false)}/>`}
    ${node}
  <//>`;
}
