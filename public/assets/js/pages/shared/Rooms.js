// Room Management (admin) / Room Status (employee): one card per room.
// Each card: cover photo, name, bed type and size, a dot per bed (guest in / reserved / free), rates,
// amenities, open repairs, and the status as four one-tap buttons. Status chips on top filter the cards.
// Admin: add, edit, photos, delete (⋯ menu). Employee: status only; the admin is notified.
import { html, useState, useEffect } from '../../lib/react.js';
import { Ic, Page, Btn, useModal, usePage, ask } from '../../components/index.js';
import { money } from '../../lib/format.js';
import { activeStay, roomCode, unitCode } from '../../lib/data.js';
import { act } from '../../lib/api.js';
import { mediaUrl } from '../../lib/media.js';
import { AMEN, BEDTYPES, roomPhotos } from '../../lib/amenities.js';
import RoomPhotos from './RoomPhotos.js';
import { reportIssue } from './ReportIssue.js';

// [status, short label, what it means]
const STATUSES = [
  ['Available', 'Available', 'Ready for guests'],
  ['Occupied', 'Occupied', 'Guests are in (set by itself at check-in)'],
  ['Cleaning', 'Cleaning', 'Needs cleaning (set by itself after a check-out); tap Available when it is done'],
  ['Maintenance', 'Repair', 'Closed for repairs: no new bookings or check-ins'],
];
const TONE = { Available: 'ok', Occupied: 'inf', Cleaning: 'warn', Maintenance: 'bad' };
const letters = n => Array.from({ length: Math.min(26, Number(n) || 0) }, (_, i) => String.fromCharCode(65 + i));

export default function Rooms(c) {
  const { db, role } = c;
  const adm = role === 'admin';
  const [sm, node] = useModal();
  const [photosOf, setPhotosOf] = useState(null);
  const [tab, setTab] = useState('All');
  const [menu, setMenu] = useState('');

  useEffect(() => {
    if (!menu) return undefined;
    const close = e => { if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.uc-menu, .uc-more')) setMenu(''); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);

  // The server sends free/guests with every room; fall back to counting allocations.
  const free = r => r.free ?? (r.beds - db.allocs.filter(a => a.room === r.id && activeStay(a)).length);
  const used = r => r.beds - free(r);
  const maintOf = r => db.maint.filter(m => m.room === r.id && m.status !== 'Resolved');
  // Each bed: 'in' (guest checked in), 'res' (reserved) or 'free', with the guest's name.
  const beds = r => letters(r.beds).map(b => {
    const stays = db.allocs.filter(a => a.room === r.id && a.bed === b && activeStay(a));
    const a = stays.find(x => x.status === 'Checked In') || stays[0];
    return { b, st: a ? (a.status === 'Checked In' ? 'in' : 'res') : 'free', who: a ? a.tenant : '' };
  });

  // Wide form: room and prices on the left, what guests see on the right, amenities and rules across the bottom.
  const fields = r => [
    { k: 'name', l: 'Room name', side: 'L' },
    {
      k: 'code', l: 'Unit code (optional)', opt: 1, ph: r ? roomCode({ name: r.name }) : 'e.g. DMR', side: 'L',
      help: 'Units are named with this code: DMR → DMR-001, DMR-002 … Leave it empty to use the room name’s initials. 1–6 letters or numbers.',
    },
    {
      k: 'beds', l: 'Units (beds)', t: 'number', min: Math.max(1, r ? used(r) : 1), side: 'L', row: 'price',
      help: r && used(r) > 0 ? 'At least ' + used(r) + ': that many are in active stays.' : undefined,
    },
    { k: 'rate', l: 'Nightly rate', t: 'number', min: 0, step: '0.01', side: 'L', row: 'price' },
    {
      k: 'mrate', l: 'Monthly rate (per 30 nights)', t: 'number', min: 0, step: '0.01', opt: 1, side: 'L',
      help: 'Optional. Stays of 30 nights or more are billed at this rate per 30 nights; the leftover nights never cost more than one more month. Leave 0 if not offered.',
    },
    { k: 'desc', l: 'Description', t: 'textarea', opt: 1, rows: 5, side: 'R', help: 'Shown on the room card and in its photo gallery on the guest page.' },
    { k: 'bedtype', l: 'Bed type', t: 'select', opt: 1, ph: 'Not set', o: BEDTYPES.map(b => [b, b]), side: 'R', row: 'bed' },
    { k: 'size', l: 'Room size (m²)', t: 'number', min: 0, step: '0.1', opt: 1, side: 'R', row: 'bed' },
    { k: 'amen', l: 'Amenities', t: 'checks', o: AMEN.map(([k, l]) => [k, l]), side: 'B' },
    { k: 'rules', l: 'House rules', t: 'textarea', opt: 1, rows: 4, side: 'R', ph: 'e.g. No smoking · Quiet hours 10 PM – 6 AM', help: 'One rule per line. Shown in the room gallery.' },
  ];
  const COLS = ['Room and prices', 'Guest page'];

  const save = async (v, r) => {
    const body = {
      name: String(v.name || '').trim(),
      code: String(v.code || '').trim().toUpperCase(),
      beds: +v.beds,
      rate: +v.rate,
      mrate: +(v.mrate || 0),
      desc: v.desc || '',
      amen: Array.isArray(v.amen) ? v.amen : [],
      bedtype: v.bedtype || '',
      size: v.size === '' || v.size === undefined ? 0 : +v.size,
      rules: String(v.rules || '').trim(),
    };
    const ok = r
      ? await act(c, 'PUT', '/rooms/' + r.id, body, body.name + ' updated · employees notified')
      : await act(c, 'POST', '/rooms', { ...body, status: 'Available' }, body.name + ' added · employees notified');
    if (ok) sm(null);
  };

  // Only the admin closes a room for repairs (Maintenance) or puts a closed room back in service.
  const lockedFor = (r, s) => (!adm && (s === 'Maintenance' || r.status === 'Maintenance')
    ? (r.status === 'Maintenance'
      ? (maintOf(r).length ? 'Closed for repairs; it goes back in service when its last report is fixed' : 'Closed for repairs; only the admin can put it back in service')
      : 'Only the admin can close a room. Use Report issue instead.')
    : '');
  const WHY = {
    Available: 'Ready for guests: it can be booked and checked into.',
    Occupied: 'Guests are in. This is normally set by itself at check-in.',
    Cleaning: 'Needs cleaning before the next guest. It is normally set by itself after a check-out.',
    Maintenance: 'Closed for repairs: no new check-ins or bookings until it is put back in service. Guests already staying are not moved.',
  };
  const setStatus = (r, status) => {
    if (status === r.status) return;
    const lock = lockedFor(r, status);
    if (lock) return c.say(lock);
    const who = adm ? 'Employees are' : 'The admin is';
    ask(sm, {
      title: status === 'Maintenance' ? 'Close ' + r.name + ' for repairs?' : r.status === 'Maintenance' ? 'Put ' + r.name + ' back in service as ' + status + '?' : 'Mark ' + r.name + ' ' + status + '?',
      note: WHY[status] + ' ' + who + ' notified.',
      cta: status === 'Maintenance' ? 'Close room' : 'Mark ' + status,
      danger: status === 'Maintenance',
    }, () => act(c, 'PUT', '/rooms/' + r.id, { status }, r.name + ' is now ' + status + ' · ' + (adm ? 'employees' : 'the admin') + ' notified'));
  };
  const addRoom = () => sm({ title: 'Add room', wide: true, cols: COLS, fields: fields(), init: { beds: 4, rate: 650, mrate: 0, amen: [] }, cta: 'Add room', onSave: v => save(v) });
  const editRoom = r => sm({
    title: 'Edit ' + r.name,
    wide: true,
    cols: COLS,
    fields: fields(r),
    init: { name: r.name, code: r.code || '', beds: r.beds, rate: r.rate, mrate: r.mrate || 0, desc: r.desc || '', amen: r.amen || [], rules: r.rules || '', bedtype: r.bedtype || '', size: +r.size > 0 ? r.size : '' },
    onSave: v => save(v, r),
  });
  const deleteRoom = r => sm({
    title: 'Delete ' + r.name + '?',
    note: 'The room will be removed from the listing and employees will be notified. Past stays keep their records.',
    cta: 'Delete',
    onSave: () => { sm(null); act(c, 'DELETE', '/rooms/' + r.id, undefined, r.name + ' deleted'); },
  });

  const counts = Object.fromEntries(STATUSES.map(([s]) => [s, db.rooms.filter(r => r.status === s).length]));
  const rows = db.rooms.filter(r => tab === 'All' || r.status === tab);
  const pg = usePage(rows.length, { sizes: [9, 18, 36], reset: tab, label: 'items' });
  const totalBeds = db.rooms.reduce((s, r) => s + Number(r.beds || 0), 0);
  const freeBeds = db.rooms.filter(r => r.status !== 'Maintenance').reduce((s, r) => s + Math.max(0, free(r)), 0);

  const Card = (r, i) => {
    const p = roomPhotos(r);
    const bs = beds(r);
    const repairs = maintOf(r);
    const am = (r.amen || []).map(k => AMEN.find(a => a[0] === k)).filter(Boolean);
    const blocked = used(r) > 0 ? 'Rooms with active stays cannot be deleted' : '';
    const items = [
      ['Edit details & rates', () => editRoom(r)],
      [p.length ? 'Manage photos' : 'Add photos', () => setPhotosOf(r.id)],
      ['Delete room', () => deleteRoom(r), 'bad', blocked],
    ];
    return html`<article key=${r.id} className=${'card rmg st-' + TONE[r.status] + (pg.node && !pg.on(i) ? ' pg-off' : '')} aria-label=${r.name}>
      <div className="rmg-ph">
        ${p.length ? html`<img src=${mediaUrl(p[0])} alt="" loading="lazy"/>` : html`<span className="rmg-none"><${Ic} n="camera" s=${26}/></span>`}
        <span className=${'rmg-st ' + TONE[r.status]}>${r.status}</span>
        ${adm
          ? html`<button type="button" className="rmg-cam" onClick=${() => setPhotosOf(r.id)} aria-label=${(p.length ? 'Manage photos of ' : 'Add photos to ') + r.name}>
              <${Ic} n="camera" s=${14}/> ${p.length || 'Add'}</button>`
          : p.length > 0 && html`<span className="rmg-cam"><${Ic} n="camera" s=${14}/> ${p.length}</span>`}
      </div>
      <div className="rmg-body">
        <header className="uc-top">
          <div className="uc-id"><strong title=${r.name}>${r.name}</strong>
            <span className="hint">${[r.bedtype, +r.size > 0 && r.size + ' m²', roomCode(r) + '-001' + (+r.beds > 1 ? ' to ' + roomCode(r) + '-' + String(r.beds).padStart(3, '0') : '')].filter(Boolean).join(' · ')}</span></div>
          ${adm && html`<button type="button" className="uc-more" aria-label=${'Actions for ' + r.name} aria-haspopup="menu" aria-expanded=${menu === r.id}
            onClick=${() => setMenu(menu === r.id ? '' : r.id)}><${Ic} n="more" s=${18}/></button>`}
          ${menu === r.id && html`<div className="uc-menu rmg-menu" role="menu">
            ${items.map(([l, fn, tone, off]) => html`<button type="button" role="menuitem" key=${l} className=${tone || ''} disabled=${!!off} title=${off || undefined}
              onClick=${() => { setMenu(''); fn(); }}>${l}${off && html`<small>${off}</small>`}</button>`)}
          </div>`}
        </header>

        <div className="rmg-beds">
          <span className="rmg-dots" aria-hidden="true">${bs.map(x => html`<i key=${x.b} className=${x.st} title=${unitCode(r, x.b) + ': ' + (x.who ? x.who + (x.st === 'res' ? ' (reserved)' : '') : 'free')}></i>`)}</span>
          <span><b>${free(r)} of ${r.beds}</b> bed${+r.beds === 1 ? '' : 's'} free</span>
        </div>

        <div className="rmg-rate">
          <b className="mono">${money(r.rate)}</b><span>/night</span>
          ${+r.mrate > 0 && html`<span className="rmg-m mono">${money(r.mrate)}<span>/month</span></span>`}
        </div>

        ${am.length > 0 && html`<ul className="rmg-amen" aria-label="Amenities">
          ${am.slice(0, 5).map(([k, l, ic]) => html`<li key=${k} title=${l}><${Ic} n=${ic} s=${14}/><span className="vh">${l}</span></li>`)}
          ${am.length > 5 && html`<li className="more" title=${am.slice(5).map(a => a[1]).join(', ')}>+${am.length - 5}</li>`}
        </ul>`}

        <div className="rmg-fixrow">
          ${repairs.length > 0 && html`<button type="button" className="rmg-fix" onClick=${() => c.go('maint')}>
            <${Ic} n="tool" s=${14}/> ${repairs.length} open repair${repairs.length > 1 ? 's' : ''}: ${repairs[0].issue}${repairs.length > 1 ? '…' : ''}</button>`}
          ${!adm && html`<button type="button" className="tn-link rmg-rep" onClick=${() => reportIssue(c, sm, { room: r.id })} aria-label=${'Report an issue in ' + r.name}>
            <${Ic} n="flag" s=${13}/> Report issue</button>`}
        </div>

        <div className="rmg-status" role="group" aria-label=${'Status of ' + r.name}>
          ${STATUSES.map(([s, l, why]) => html`<button type="button" key=${s} className=${TONE[s]} aria-pressed=${r.status === s}
            disabled=${r.status !== s && !!lockedFor(r, s)} title=${lockedFor(r, s) && r.status !== s ? lockedFor(r, s) : s + ': ' + why} onClick=${() => setStatus(r, s)}>${l}</button>`)}
        </div>
      </div>
    </article>`;
  };

  return html`<${Page} title=${adm ? 'Room Management' : 'Room Status'}>
    <div className="card uc-bar">
      <div className="lg-chips" role="group" aria-label="Show rooms">
        <button type="button" aria-pressed=${tab === 'All'} onClick=${() => setTab('All')}>All rooms <span>${db.rooms.length}</span></button>
        ${STATUSES.map(([s]) => html`<button type="button" key=${s} className=${'t-' + TONE[s]} aria-pressed=${tab === s} onClick=${() => setTab(s)}>
          <i className=${'rmg-dot ' + TONE[s]} aria-hidden="true"></i>${s} <span>${counts[s]}</span></button>`)}
      </div>
      <span className="rmg-sum"><b>${freeBeds}</b> of ${totalBeds} units free</span>
      ${adm && html`<${Btn} onClick=${addRoom}><${Ic} n="plus" s=${16}/> Add room<//>`}
      <p className="hint uc-help">${adm
        ? 'Tap a status to change it; employees are notified. Use ⋯ to edit rates, photos or delete a room.'
        : 'Tap a status as you work (for example Cleaning → Available after cleaning). The admin is notified. Only the admin closes a room for repairs; use Report issue for a problem.'}
        <span className="rmg-key"><i className="in"></i>guest in <i className="res"></i>reserved <i className="free"></i>free</span></p>
    </div>
    ${rows.length
      ? html`<div className="rmg-grid">${rows.map(Card)}</div>${pg.node && html`<div className="card uc-pager">${pg.node}</div>`}`
      : html`<div className="card"><p className="hint" style=${{ margin: 0 }}>${tab === 'All' ? 'No rooms yet.' : 'No rooms are ' + tab.toLowerCase() + ' right now.'}</p></div>`}
    ${node}
    ${photosOf && html`<${RoomPhotos} c=${c} id=${photosOf} onClose=${() => setPhotosOf(null)}/>`}
  <//>`;
}
