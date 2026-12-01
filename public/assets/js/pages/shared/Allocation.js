// Allocation (both roles), as a front desk day view:
//  - Toolbar: today's date, search, New allocation (admin) / Walk-in guest (employee).
//  - Three columns: Arriving (reserved stays due today or overdue → Check in), In house (→ Check out, with
//    leaving-today and past-check-out flags), Requests waiting (online reservations + walk-in requests).
//  - All stays below: Upcoming, In house, Checked out, Cancelled / no-show, All, and the request history.
//  - A reserved guest who did not come is marked No-show (button on overdue rows, both roles), or by the system after
//    the hours set in Settings › Limits & alerts (counted from the check-in time). Either way the unit is freed and the
//    unpaid stay bill removed. "Arriving late" holds the reservation until the expected arrival, so it stays valid;
//    a no-show who still comes is checked in with "Guest arrived · check in" while the unit is free.
import { html, useState, useEffect } from '../../lib/react.js';
import { Badge, Ic, Page, Tbl, Btn, useModal, usePage, CollectDue, ask } from '../../components/index.js';
import { money, fmtD, fmtDT, nights, today, dd, addDays } from '../../lib/format.js';
import { roomName, tenantName, activeStay, stayAmount, resStay, resBeds, unitCode, unitOf, unitPlace, freeUnitsFor, guestClashFor, resTenant, isLate, limitsOf, almostFull } from '../../lib/data.js';
import { act } from '../../lib/api.js';

// Units free tonight (from the server). For a stay on other dates use freeUnitsFor(db, room, in, out):
// a unit is free when no reserved or checked-in stay holds it on any of those nights (no double booking).
const roomFree = (db, r) => r.free ?? freeUnitsFor(db, r, today(), dd(1)).length;
const resOut = r => (r.out && r.out > r.date ? r.out : addDays(r.date, 1));
// "DMR-002, Dec 3 → Dec 5" for clash warnings.
const clashText = (db, a) => unitOf(db, a.room, a.bed) + ', ' + fmtD(a.in) + ' → ' + fmtD(a.out);

// Admin-only "New allocation" dialog. Bed choices depend on the chosen room and the
// estimate depends on all fields, so this is a small custom form instead of the generic Form.
function NewAllocation({ c, onClose }) {
  const { db } = c;
  const [v, setV] = useState({ tid: '', room: '', bed: '', in: today(), out: dd(1) });
  const [busy, setBusy] = useState(false);
  const [second, setSecond] = useState(false); // "Yes, give this guest another unit on the same nights"
  const set = (k, x) => setV(o => ({ ...o, [k]: x }));

  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const datesOk = v.in && v.out && v.out > v.in;
  // Units free on every night of the chosen dates (rooms with none are listed but cannot be picked).
  const freeFor = r => (datesOk ? freeUnitsFor(db, r, v.in, v.out) : []);
  const rooms = db.rooms.filter(r => r.status !== 'Maintenance');
  const anyFree = rooms.some(r => freeFor(r).length > 0);
  const tenants = [...db.tenants].sort((a, b) => a.name.localeCompare(b.name));
  const room = rooms.find(r => r.id === v.room);
  const beds = room ? freeFor(room) : [];
  const bedTaken = v.bed && room && datesOk && !beds.includes(v.bed);
  const n = datesOk ? nights(v.in, v.out) : 0;
  const amt = room && datesOk ? stayAmount(room, v.in, v.out) : 0;
  const monthly = room && +room.mrate > 0 && n >= 30;
  // The same guest already booked on any of these nights?
  const clash = datesOk ? guestClashFor(db, v.tid, v.in, v.out) : undefined;

  const submit = async e => {
    e.preventDefault();
    if (!datesOk) return c.say('Check-out must be after check-in');
    if (room && !beds.length) return c.say(room.name + ' has no unit free on all of those nights');
    if (bedTaken) return c.say(unitCode(room, v.bed) + ' is already booked on some of those nights');
    if (clash && !second) return c.say(tenantName(db, v.tid) + ' already has ' + clashText(db, clash) + '. Tick the box to give them another unit.');
    setBusy(true);
    const body = { tid: v.tid, room: v.room, in: v.in, out: v.out };
    if (v.bed) body.bed = v.bed;
    if (clash) body.sameGuest = true;
    const r = await act(c, 'POST', '/allocs', body,
      'Allocated ' + tenantName(db, v.tid) + ' to ' + (room ? room.name : 'room') + ' · bill created, employees notified');
    setBusy(false);
    if (r) onClose();
  };

  return html`<div className="ov" onClick=${onClose}>
    <form className="modal" role="dialog" aria-modal="true" aria-label="New allocation" onClick=${e => e.stopPropagation()} onSubmit=${submit}>
      <h2>New allocation</h2>
      ${!tenants.length && html`<p className="err">There are no tenants yet. Add the guest in Tenant Records first.</p>`}
${datesOk && !anyFree && html`<p className="err">Every room is fully booked on at least one of these nights. Try other dates.</p>`}
      <label>Tenant
        <select required value=${v.tid} onChange=${e => set('tid', e.target.value)}>
          <option value="">Select…</option>
          ${tenants.map(t => html`<option key=${t.id} value=${t.id}>${t.name}${t.phone ? ' · ' + t.phone : ''}</option>`)}
        </select>
      </label>
      ${clash && html`<div className="ri-note warn" style=${{ marginTop: -4, marginBottom: 10 }}>
        <b>${tenantName(db, v.tid)} is already booked on these nights: ${clashText(db, clash)}</b>
        <label className="chk"><input type="checkbox" checked=${second} onChange=${e => setSecond(e.target.checked)}/><span>Yes, give them another unit too (e.g. for family)</span></label>
      </div>`}
      <label>Room
        <select required value=${v.room} onChange=${e => setV(o => ({ ...o, room: e.target.value, bed: '' }))}>
          <option value="">Select…</option>
${rooms.map(r => { const f = freeFor(r).length; return html`<option key=${r.id} value=${r.id} disabled=${datesOk && !f}>${r.name} (${datesOk ? (f ? f + ' free on these dates' : 'fully booked on these dates') : 'pick dates'} · ${money(r.rate)}/night)</option>`; })}
        </select>
      </label>
      <label>Unit
        <select value=${v.bed} disabled=${!room} onChange=${e => set('bed', e.target.value)}>
          <option value="">${room ? (beds.length ? 'First free unit' : 'No unit free on these dates') : 'Choose a room first'}</option>
          ${beds.map(b => html`<option key=${b} value=${b}>${unitCode(room, b)}</option>`)}
          ${bedTaken && html`<option value=${v.bed} disabled>${unitCode(room, v.bed)} (booked on these dates)</option>`}
        </select>
      </label>
      ${bedTaken && html`<p className="err" style=${{ marginTop: -6 }}>${unitCode(room, v.bed)} is booked on some of these nights. Pick another unit.</p>`}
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
        <button className="btn" disabled=${busy || !anyFree || !tenants.length}>${busy ? 'Saving…' : 'Allocate'}</button>
      </div>
    </form>
  </div>`;
}

export default function Allocation(c) {
  const { db, role } = c;
  const adm = role === 'admin';
  const [sm, node] = useModal();
  // Opened from the dashboard's Overdue list: c.sel = { allocTab, allocQ } picks the tab and fills the search.
  const [q, setQ] = useState(() => (c.sel && c.sel.allocQ) || '');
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

  // Both roles: a reserved guest who did not come. Frees the unit and removes the unpaid stay bill.
  const noShow = a => ask(sm, {
    title: 'Mark ' + who(a) + ' as a no-show?',
    note: 'Use this when the guest did not arrive. The reservation is marked No-show, ' + unitOf(db, a.room, a.bed) + ' is free again and its unpaid stay bill is removed. '
      + (adm ? 'Employees are' : 'The admin is') + ' notified. If nobody does this, the system does it ' + limitsOf(db).noShowHours + ' hours after the check-in time.',
    cta: 'Mark no-show',
    danger: true,
  }, () => act(c, 'POST', '/allocs/' + a.id + '/noshow', {}, who(a) + ' marked as no-show · unit freed'));

  // Both roles: the guest called to say they will be late. The reservation stays valid (not marked no-show) until then.
  const lateHold = a => sm({
    title: who(a) + ' is arriving late',
    note: 'The reservation stays valid until this time, so the system does not mark it no-show. ' + (adm ? 'Employees are' : 'The admin is') + ' notified.',
    fields: [
      { k: 'd', l: 'Expected arrival date', t: 'date', min: t, max: addDays(a.out, -1), row: 'when' },
      { k: 'tm', l: 'Time', t: 'time', row: 'when' },
    ],
    init: a.late_until ? { d: a.late_until.slice(0, 10), tm: a.late_until.slice(11, 16) } : { d: t, tm: '23:00' },
    cta: 'Keep it reserved',
    onSave: async v => {
      if (!v.d || !v.tm) return c.say('Enter the expected arrival date and time');
      if (await act(c, 'POST', '/allocs/' + a.id + '/late', { until: v.d + ' ' + v.tm }, who(a) + ' is held for a late arrival')) sm(null);
    },
  });
  const unhold = a => ask(sm, { title: 'Remove the late-arrival hold?', note: who(a) + ' can be marked no-show again ' + limitsOf(db).noShowHours + ' hours after the check-in time.', cta: 'Remove hold' },
    () => act(c, 'POST', '/allocs/' + a.id + '/late', { until: '' }, 'Late-arrival hold removed'));
  // Both roles: a guest marked no-show who still came. Valid again and checked in, if the unit was not given away.
  const arrived = a => ask(sm, {
    title: 'Check in ' + who(a) + ' now?',
    note: 'They were marked no-show but have arrived. The reservation becomes valid again, its stay bill is restored and they are checked in to '
      + unitOf(db, a.room, a.bed) + '. This only works if the unit was not given to someone else.',
    cta: 'Check in',
  }, () => act(c, 'POST', '/allocs/' + a.id + '/arrived', {}, who(a) + ' checked in · stay bill restored'));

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
    // Units free on every night of the requested stay (not just tonight).
    const f = freeUnitsFor(db, rm, r.date, resOut(r)).length;
    if (f <= 0) return 'Fully booked on those dates';
    if (f < resBeds(r)) return 'Only ' + f + ' unit(s) free on those dates; the guest asked for ' + resBeds(r);
    return '';
  };
  // A returning guest who already has a stay on those nights (approving would book them twice).
  const resClash = r => { const t = resTenant(db, r); return t ? guestClashFor(db, t.id, r.date, resOut(r)) : undefined; };
  const decide = (r, status) => {
    if (status === 'Approved') {
      const clash = resClash(r);
      ask(sm, {
        title: 'Approve ' + (r.src === 'walkin' ? 'walk-in request ' : 'reservation ') + r.ref + '?',
        note: r.name + ' · ' + roomName(db, r.room) + ' · ' + resStay(r) + '. This creates the stay and its bill' + (r.src === 'walkin' ? ', and ' + r.by + ' is notified.' : '. The guest sees "Approved" on the guest page.'),
        extra: clash && (() => html`<p className="ri-note warn"><b>${r.name} is already booked on these nights: ${clashText(db, clash)}.</b>
          Approving gives them a second unit. Decline instead if this is a repeat request.</p>`),
        cta: clash ? 'Approve anyway' : 'Approve',
        danger: !!clash,
      }, () => act(c, 'PUT', '/res/' + r.ref, clash ? { status, sameGuest: true } : { status }, 'Approved ' + r.ref + ' · stay and bill created, employees notified'));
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
  const bookable = db.rooms.filter(r => r.status !== 'Maintenance');
  const freeOn = (r, v) => (v.date && v.out && v.out > v.date ? freeUnitsFor(db, r, v.date, v.out).length : 0);
  const walkIn = () => sm({
    title: 'Walk-in guest',
    note: 'Sends a request to the admin. Once approved, the stay and its bill are created and you can check the guest in.',
    wide: true,
    cols: ['Guest', 'Stay'],
    fields: [
      { k: 'name', l: 'Guest name', auto: 'off', side: 'L' },
      { k: 'contact', l: 'Phone or email', ph: '0917 123 4567', side: 'L' },
      { k: 'room', l: 'Room', t: 'select', o: v => bookable.map(r => { const f = freeOn(r, v); return [r.id, r.name + ' (' + (f ? f + ' free on these dates' : 'fully booked on these dates') + ' · ' + money(r.rate) + '/night)']; }), side: 'R' },
      { k: 'date', l: 'Check-in', t: 'date', min: today(), side: 'R', row: 'dates' },
      { k: 'out', l: 'Check-out', t: 'date', min: addDays(today(), 1), side: 'R', row: 'dates' },
      { k: 'beds', l: 'Units', t: 'number', min: 1, max: 26, step: 1, help: 'One unit per person.', side: 'R' },
      { k: 'note', l: 'Note for the admin (optional)', t: 'textarea', opt: 1, rows: 3, side: 'L', ph: 'e.g. Paying cash on arrival, needs a lower bunk' },
    ],
    init: { beds: 1, date: today(), out: dd(1) },
    extra: v => {
      const rm = bookable.find(r => r.id === v.room);
      const ok = v.date && v.out && v.out > v.date;
      if (!rm || !ok) return html`<p className="hint" style=${{ marginTop: -4 }}>${ok ? 'Choose a room to see the estimate.' : 'Check-out must be after check-in.'}</p>`;
      const n = Math.max(1, Math.floor(+v.beds || 1));
      const free = freeOn(rm, v);
      return html`<div className="card" style=${{ background: 'var(--pri2)', borderColor: 'transparent', marginBottom: 12 }}>
        <div className="row" style=${{ justifyContent: 'space-between' }}><span style=${{ color: 'var(--mut)', fontSize: 13 }}>Estimated bill</span>
          <b className="mono">${money(stayAmount(rm, v.date, v.out) * n)}</b></div>
        <div className="hint">${nights(v.date, v.out)} night(s) in ${rm.name}${n > 1 ? ' × ' + n + ' beds' : ''}</div>
${n > free && html`<div style=${{ color: 'var(--bad)', fontSize: 13 }}>${free ? 'Only ' + free + ' unit(s) free in this room on these dates.' : 'This room is fully booked on these dates.'}</div>`}
      </div>`;
    },
    cta: 'Send to admin',
    onSave: async v => {
      if (!(v.out > v.date)) return c.say('Check-out must be after check-in');
      const rm = bookable.find(r => r.id === v.room);
      const want = Math.max(1, Math.floor(+v.beds || 1));
      if (rm && freeOn(rm, v) < want) return c.say(rm.name + ' does not have ' + want + ' unit(s) free on all of those nights');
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
    ['can', 'Cancelled / no-show', db.allocs.filter(a => a.status === 'Cancelled' || a.status === 'No-show').sort((a, b) => b.in.localeCompare(a.in)), 'stay'],
    ['all', 'All stays', [...db.allocs].sort((a, b) => b.in.localeCompare(a.in)), 'stay'],
    ['hist', 'Request history', db.res.filter(r => r.status !== 'Pending').sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || String(b.date).localeCompare(String(a.date))), 'req'],
  ];
  const WORK = ['arr', 'in', 'req']; // tabs with something to do today; shown with their count
  const n = k => GROUPS.find(g => g[0] === k)[2].length;
  const pending = n('req');
  // Open on the tab that needs attention first.
  const [tab, setTabK] = useState(() => (c.sel && c.sel.allocTab) || (adm && pending ? 'req' : n('arr') ? 'arr' : 'in'));
  useEffect(() => { if (c.sel && (c.sel.allocTab || c.sel.allocQ)) c.setSel(''); }, []);
  const [kTab, , rowsAll, kind] = GROUPS.find(g => g[0] === tab) || GROUPS[0];
  const rows = rowsAll.filter(x => (kind === 'req' ? resMatch(x) : stayMatch(x)));
  const pg = usePage(rows.length, { reset: tab + '|' + q });
  const nextArrival = GROUPS[3][2][0];
  const leaving = GROUPS[1][2].filter(a => a.out <= t).length;

  const timing = a => {
    if (a.status === 'Reserved') {
      const occ = occupant(a);
      if (occ && a.in <= t) return html`<span className="badge bad" title=${who(occ) + ' has not checked out yet'}>Unit still occupied</span>`;
      if (a.late_until) return html`<span className="badge inf" title=${'Set by ' + (a.late_by || 'staff') + ': not marked no-show before then'}>Arriving late · ${fmtDT(a.late_until)}</span>`;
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
  // Mark no-show is offered from the check-in date on (as a button once the date has passed, see main()).
  const extras = a => [
    ...(a.status === 'Reserved' && a.in <= addDays(t, 1) ? [[a.late_until ? 'Change late arrival' : 'Arriving late', () => lateHold(a)]] : []),
    ...(a.status === 'Reserved' && a.late_until ? [['Remove late-arrival hold', () => unhold(a)]] : []),
    ...(a.status === 'Reserved' && a.in === t ? [['Mark no-show', () => noShow(a)]] : []),
    ...(adm && a.status === 'Reserved' ? [['Cancel stay', () => cancel(a)], ['Remove record', () => remove(a)]]
      : adm && a.status !== 'Checked In' ? [['Remove record', () => remove(a)]] : []),
  ];
  // Someone else still checked into this unit (e.g. past their check-out): check-in waits until they leave.
  const occupant = a => db.allocs.find(o => o.id !== a.id && o.room === a.room && String(o.bed) === String(a.bed) && o.status === 'Checked In');
  const main = a => {
    const maint = underMaint(a);
    const occ = a.status === 'Reserved' && occupant(a);
    const why = maint ? 'Room is under maintenance' : occ ? unitOf(db, a.room, a.bed) + ' is still occupied by ' + who(occ) + '. Check them out first.' : undefined;
    if (a.status === 'Reserved') return html`${a.in < t && html`<${Btn} c="ghost" title="The guest did not arrive: free the unit" onClick=${() => noShow(a)}>No-show<//>`}
      <${Btn} disabled=${!!why} title=${why} onClick=${() => checkIn(a)}><${Ic} n="key" s=${14}/> Check in<//>`;
    if (a.status === 'Checked In') return html`<${Btn} onClick=${() => checkOut(a)}><${Ic} n="out" s=${14}/> Check out<//>`;
    if (a.status === 'No-show' && a.out > t) return html`<${Btn} c="ghost" title="They came after all: check them in if the unit is still free" onClick=${() => arrived(a)}><${Ic} n="key" s=${14}/> Guest arrived · check in<//>`;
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
      <span className="al-who"><b>${who(a)}</b>${(tab === 'all' || tab === 'can') && html` <${Badge} t=${a.status}/>`}</span>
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
        ${r.status === 'Pending' && isLate(db, 'res', r.ref) && html`<span title=${'Waiting over ' + limitsOf(db).resHours + ' h for a decision'}><${Badge} t="Overdue"/></span>`}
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
    ${almostFull(db) !== null && html`<p className="card full-warn" role="status"><${Ic} n="bed" s=${18}/>
      <span><b>Almost full:</b> ${almostFull(db) === 0 ? 'no unit is free tonight' : 'only ' + almostFull(db) + ' unit' + (almostFull(db) === 1 ? ' is' : 's are') + ' free tonight'}.
      <span className="hint">Warning at ${limitsOf(db).almostFull} or fewer free units.</span></span></p>`}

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
        can: 'Cancelled stays and guests who did not arrive (no-show).',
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
