// Maintenance Requests (both roles), like Break and Chill:
//   the employee reports issues (Report issue) and follows them; the admin receives the reports and
//   moves each repair along: Start repair → Mark fixed (→ Reopen), and edits or deletes.
// A board with three columns, Open → In progress → Fixed. Tap a card for the Issue Details window
// (the bell notice for a report opens the same window).
import { html, useState, useEffect } from '../../lib/react.js';
import { Ic, Page, Btn, Form, useModal, usePage, ask } from '../../components/index.js';
import { fmtD, fmtDT, relTime, today } from '../../lib/format.js';
import { roomName, unitCode, isLate, limitsOf } from '../../lib/data.js';
import { act } from '../../lib/api.js';
import { reportIssue, ISSUE_TYPES, ISSUE_ICON, MIN_ISSUE, issueType, bedsOf, whereOf } from './ReportIssue.js';

const COLS = [
  ['Open', 'Open', 'bad', 'Reported, not started yet'],
  ['In Progress', 'In progress', 'warn', 'The admin is having it fixed'],
  ['Resolved', 'Fixed', 'ok', 'Done; the room goes back in service when its last repair is fixed'],
];
// The admin's next step for a report: [new status, button label].
const NEXT = { Open: ['In Progress', 'Start repair'], 'In Progress': ['Resolved', 'Mark fixed'], Resolved: ['Open', 'Reopen'] };
const STATUS_TXT = { Open: 'Open, not started', 'In Progress': 'Being fixed', Resolved: 'Fixed' };
// "today", "yesterday", "3 days ago" from a Y-m-d date.
const age = d => {
  const n = Math.round((Date.parse(today()) - Date.parse(d)) / 864e5);
  return !(n >= 0) ? fmtD(d) : n === 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago';
};

export default function Maintenance(c) {
  const { db, role, user } = c;
  const adm = role === 'admin';
  const [sm, node] = useModal();
  const [roomF, setRoomF] = useState('');
  const [cat, setCat] = useState(''); // category filter
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState('');
  const [detId, setDetId] = useState(''); // the report shown in Issue Details

  useEffect(() => {
    if (!menu) return undefined;
    const close = e => { if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.uc-menu, .uc-more')) setMenu(''); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);

  // A bell notice "maint#<id>" lands here with c.sel.maint: open that report's details.
  const selId = c.sel && c.sel.maint;
  const selAt = c.sel && c.sel.at;
  useEffect(() => {
    if (!selId) return;
    c.setSel('');
    if (db.maint.some(x => x.id === selId)) setDetId(selId);
    else c.say('That report was deleted');
  }, [selId, selAt]);

  const roomOpts = db.rooms.map(r => [r.id, r.name + (r.status === 'Maintenance' ? ' (out of service)' : '')]);
  const room = id => db.rooms.find(r => r.id === id);

  // Employees report; the admin receives.
  const create = () => reportIssue(c, sm, { room: roomF || '' });

  const edit = m => sm({
    title: 'Edit report',
    wide: 'md',
    fields: [
      { k: 'type', l: 'Category', t: 'select', o: ISSUE_TYPES.map(x => [x, x]), side: 'L' },
      { k: 'room', l: 'Room', t: 'select', o: roomOpts, side: 'L' },
      { k: 'bed', l: 'Unit (optional)', t: 'select', opt: true, ph: 'The whole room', o: v => bedsOf(room(v.room)).map(b => [b, unitCode(room(v.room), b)]), dis: v => !v.room, side: 'L' },
      { k: 'issue', l: 'Description', t: 'textarea', rows: 8, side: 'R' },
    ],
    init: { type: issueType(m), room: m.room, bed: m.bed || '', issue: m.issue },
    onSave: async v => {
      const issue = String(v.issue || '').trim();
      if (issue !== m.issue && issue.length < MIN_ISSUE) return c.say('Describe the issue in at least ' + MIN_ISSUE + ' characters');
      // A bed that is not in the chosen room does not carry over.
      const bed = bedsOf(room(v.room)).includes(v.bed) ? v.bed : '';
      const r = await act(c, 'PUT', '/maint/' + m.id, { type: v.type, room: v.room, bed, issue }, 'Report updated');
      if (r) sm(null);
    },
  });

  // Admin only. `from` makes the server refuse the change if someone else already moved the report.
  const setStatus = (m, status) => {
    if (status === m.status) return;
    let msg = roomName(db, m.room) + ': ' + (status === 'In Progress' ? 'repair started' : 'reopened') + ' · employees notified';
    if (status === 'Resolved') {
      const rm = room(m.room);
      const othersOpen = db.maint.some(x => x.id !== m.id && x.room === m.room && x.status !== 'Resolved');
      msg = 'Marked fixed' + (m.by_id && m.by_id !== user.id ? ' · ' + (m.by || 'reporter') + ' notified' : '')
        + (rm && rm.status === 'Maintenance' && !othersOpen ? ' · ' + rm.name + ' back in service' : '');
    }
    return act(c, 'PUT', '/maint/' + m.id, { status, from: m.status }, msg);
  };

  // The same change with a confirmation first (card buttons and the links in the details window).
  const ASK = {
    'In Progress': m => ['Start the repair?', 'The report moves to In progress. Employees are notified.', 'Start repair'],
    Resolved: m => ['Mark it fixed?', (m.by ? m.by + ' gets a bell.' : 'Employees are notified.')
      + (db.maint.some(x => x.id !== m.id && x.room === m.room && x.status !== 'Resolved') || (room(m.room) || {}).status !== 'Maintenance' ? '' : ' ' + roomName(db, m.room) + ' goes back in service.'), 'Mark fixed'],
    Open: m => [m.status === 'Resolved' ? 'Reopen this report?' : 'Move it back to Open?', 'It goes back to Open. Employees are notified.', m.status === 'Resolved' ? 'Reopen' : 'Back to open'],
  };
  const confirmStatus = (m, status) => {
    const [title, note, cta] = ASK[status](m);
    ask(sm, { title, note: whereOf(db, m) + ' · ' + m.issue + '. ' + note, cta }, () => setStatus(m, status));
  };
  // Only the admin closes a room; it goes back in service by itself when its last report is fixed.
  const closeRoom = m => {
    const rm = room(m.room);
    if (!rm) return;
    const n = db.allocs.filter(a => a.room === rm.id && a.status === 'Checked In').length;
    ask(sm, {
      title: 'Close ' + rm.name + ' for repairs?',
      note: 'No new check-ins or bookings until its last report is fixed; then it goes back in service by itself.'
        + (n ? ' ' + n + ' guest' + (n > 1 ? 's are' : ' is') + ' staying there and ' + (n > 1 ? 'are' : 'is') + ' not moved.' : '') + ' Employees are notified.',
      cta: 'Close room', danger: true,
    }, () => act(c, 'PUT', '/rooms/' + rm.id, { status: 'Maintenance' }, rm.name + ' closed for repairs · employees notified'));
  };

  const del = m => sm({
    title: 'Delete this report?',
    note: whereOf(db, m) + ' · ' + m.issue,
    cta: 'Delete',
    onSave: () => { sm(null); act(c, 'DELETE', '/maint/' + m.id, undefined, 'Report deleted'); },
  });

  // Issue Details, built from the current data on every render (so the automatic refresh keeps it up to date).
  const det = detId ? db.maint.find(x => x.id === detId) : null;
  useEffect(() => { if (detId && !det) { setDetId(''); c.say('That report was deleted'); } }, [detId, !!det]);
  const Details = m => {
    const rm = room(m.room);
    const guests = db.allocs.filter(a => a.room === m.room && a.status === 'Checked In' && (!m.bed || a.bed === m.bed)).length;
    const [nextS, nextL] = NEXT[m.status] || NEXT.Open;
    const t = issueType(m);
    const line = (l, v) => html`<div className="ri-item"><span>${l}</span><b>${v}</b></div>`;
    const close = () => setDetId('');
    const then = fn => () => { close(); fn(); };
    return html`<${Form} key=${m.id} title="Issue details" cancel="Close" onClose=${close}
      cta=${adm ? nextL : null}
      onSave=${() => { close(); confirmStatus(m, nextS); }}
      extra=${() => html`<div className="ri-details">
        <div className="ri-head">
          <span className="ri-ic" aria-hidden="true"><${Ic} n=${ISSUE_ICON[t] || 'tool'} s=${20}/></span>
          <div><b>${t}${m.type ? '' : html` <span className="hint">(guessed)</span>`}</b><span className="hint">${whereOf(db, m)}</span></div>
        </div>
        <div className="ri-grid">
          ${line('Status', STATUS_TXT[m.status] || m.status)}
          ${line('Reported by', m.by || '–')}
          ${line('Reported', m.at ? fmtDT(m.at) : fmtD(m.date) + ' · ' + age(m.date))}
          ${line('Room now', rm ? (rm.status === 'Maintenance' ? 'Out of service' : rm.status) : 'Room removed')}
          ${line(m.bed ? 'Guest in ' + unitCode(rm || {}, m.bed) : 'Guests in the room', guests ? guests + ' checked in' : 'None')}
          ${m.status === 'Resolved' && line('Fixed by', (m.resolved_by || '–') + (m.resolved_at ? ' · ' + fmtDT(m.resolved_at) : ''))}
        </div>
        <div className="ri-desc"><span>Description</span><p>${m.issue}</p></div>
        ${adm
          ? html`<div className="ri-more">
              ${m.status === 'In Progress' && html`<button type="button" className="tn-link" onClick=${then(() => confirmStatus(m, 'Open'))}>Back to open</button>`}
              ${m.status === 'Open' && html`<button type="button" className="tn-link" onClick=${then(() => confirmStatus(m, 'Resolved'))}>Already fixed</button>`}
              ${m.status !== 'Resolved' && rm && rm.status !== 'Maintenance' && html`<button type="button" className="tn-link bad" onClick=${then(() => closeRoom(m))}>Close the room</button>`}
              <button type="button" className="tn-link" onClick=${then(() => edit(m))}>Edit</button>
              <button type="button" className="tn-link bad" onClick=${then(() => del(m))}>Delete</button>
            </div>`
          : html`<p className="hint ri-wait">${m.status === 'Resolved'
            ? 'Fixed. Still broken? Report it again with Report issue.'
            : 'The admin has this report' + (m.status === 'In Progress' ? ' and is having it fixed.' : '.') + (String(m.by_id) === String(user.id) ? ' You get a bell when it is fixed.' : '')}</p>`}
      </div>`}/>`;
  };

  // Filters apply to all three columns.
  const needle = q.trim().toLowerCase();
  const base = db.maint.filter(m => (!roomF || m.room === roomF)
    && (!needle || [m.issue, m.by, m.resolved_by, whereOf(db, m), issueType(m)].some(x => String(x || '').toLowerCase().includes(needle))));
  const catCount = k => base.filter(m => issueType(m) === k && m.status !== 'Resolved').length;
  const shown = base.filter(m => !cat || issueType(m) === cat);
  const inCol = s => shown.filter(m => m.status === s).sort(s === 'Resolved'
    ? (a, b) => String(b.resolved_at || b.date).localeCompare(String(a.resolved_at || a.date))
    // Open work: whoever has waited longest first.
    : (a, b) => String(a.at || a.date).localeCompare(String(b.at || b.date)));
  const reset = [roomF, cat, q].join('|');
  const cols = COLS.map(([s, l, tone, why]) => ({ s, l, tone, why, list: inCol(s) }));
  const pgs = [usePage(cols[0].list.length, { sizes: [5, 10, 25], reset, label: 'items' }),
    usePage(cols[1].list.length, { sizes: [5, 10, 25], reset, label: 'items' }),
    usePage(cols[2].list.length, { sizes: [5, 10, 25], reset, label: 'items' })];
  const closed = db.rooms.filter(r => r.status === 'Maintenance');
  const roomsWith = db.rooms.map(r => [r, db.maint.filter(m => m.room === r.id && m.status !== 'Resolved').length]);

  const Card = (m, i, pg) => {
    const rm = room(m.room);
    const isClosed = rm && rm.status === 'Maintenance' && m.status !== 'Resolved';
    const mine = !!m.by_id && String(m.by_id) === String(user.id);
    return html`<li key=${m.id} className=${'mt-card' + (pg.node && !pg.on(i) ? ' pg-off' : '')}>
      <header className="mt-top">
        <strong>${whereOf(db, m)}</strong>
        ${isClosed && html`<span className="mt-closed" title="No bookings or check-ins until its last repair is fixed">Room closed</span>`}
        ${m.status !== 'Resolved' && isLate(db, 'maint', m.id) && html`<span className="mt-late" title=${'Not fixed after ' + limitsOf(db).maintDays + ' days'}>Overdue</span>`}
        ${adm && html`<button type="button" className="uc-more mt-more" aria-label=${'Actions for this request'} aria-haspopup="menu"
          aria-expanded=${menu === m.id} onClick=${() => setMenu(menu === m.id ? '' : m.id)}><${Ic} n="more" s=${16}/></button>`}
        ${menu === m.id && html`<div className="uc-menu mt-menu" role="menu">
          <button type="button" role="menuitem" onClick=${() => { setMenu(''); setDetId(m.id); }}>Details</button>
          <button type="button" role="menuitem" onClick=${() => { setMenu(''); edit(m); }}>Edit report</button>
          <button type="button" role="menuitem" className="bad" onClick=${() => { setMenu(''); del(m); }}>Delete report</button>
        </div>`}
      </header>
      <button type="button" className="mt-open" onClick=${() => setDetId(m.id)} title="Show the details">
        <span className="mt-type"><${Ic} n=${ISSUE_ICON[issueType(m)] || 'tool'} s=${13}/>${issueType(m)}</span>
        <span className="mt-issue">${m.issue}</span>
      </button>
      <p className="mt-meta hint">
        ${m.status === 'Resolved'
          ? html`<${Ic} n="check" s=${12}/> Fixed${m.resolved_by ? ' by ' + m.resolved_by : ''}${m.resolved_at ? ' · ' + relTime(m.resolved_at.replace(' ', 'T')) : ''}`
          : html`Reported${m.by ? ' by ' + (mine ? 'you' : m.by) : ''} · ${age(m.date)}`}
      </p>
      ${adm
        ? html`<div className="mt-acts">
            ${m.status === 'Open' && html`<${Btn} onClick=${() => confirmStatus(m, 'In Progress')}>Start repair <${Ic} n="arrow" s=${14}/><//>
              <${Btn} c="ghost" onClick=${() => confirmStatus(m, 'Resolved')}><${Ic} n="check" s=${14}/> Fixed<//>`}
            ${m.status === 'In Progress' && html`<${Btn} onClick=${() => confirmStatus(m, 'Resolved')}><${Ic} n="check" s=${14}/> Mark fixed<//>
              <button type="button" className="tn-link" onClick=${() => confirmStatus(m, 'Open')}>Back to open</button>`}
            ${m.status === 'Resolved' && html`<button type="button" className="tn-link" title=${'Reported ' + fmtD(m.date) + (m.resolved_at ? ', fixed ' + fmtDT(m.resolved_at) : '')}
              onClick=${() => confirmStatus(m, 'Open')}>Not fixed? Reopen</button>`}
          </div>`
        : m.status !== 'Resolved' && html`<p className="mt-wait"><${Ic} n="clock" s=${13}/> ${m.status === 'In Progress' ? 'The admin is having it fixed' : 'Sent to the admin, waiting'}</p>`}
    </li>`;
  };

  return html`<${Page} title="Maintenance Requests">
    <div className="card uc-bar">
      <select className="mt-room" aria-label="Room" value=${roomF} onChange=${e => setRoomF(e.target.value)}>
        <option value="">All rooms</option>
        ${roomsWith.map(([r, n]) => html`<option key=${r.id} value=${r.id}>${r.name}${n ? ' (' + n + ' open)' : ''}</option>`)}
      </select>
      <select className="mt-room" aria-label="Category" value=${cat} onChange=${e => setCat(e.target.value)}>
        <option value="">All categories</option>
        ${ISSUE_TYPES.map(k => html`<option key=${k} value=${k}>${k}${catCount(k) ? ' (' + catCount(k) + ' open)' : ''}</option>`)}
      </select>
      <label className="ib-search uc-q mt-q"><${Ic} n="search" s=${15}/>
        <input type="search" placeholder="Search issue, room or person" aria-label="Search requests" value=${q} onInput=${e => setQ(e.target.value)}/>
      </label>
      ${!adm && html`<${Btn} onClick=${create}><${Ic} n="flag" s=${16}/> Report issue<//>`}
      <p className="hint uc-help">${adm
        ? html`Reports from employees arrive here and in your bell. Move each one along: <b>Start repair</b>, then <b>Mark fixed</b>. Whoever reported it hears when it is fixed.`
        : html`Something broken? Use <b>Report issue</b> (also on each room card and bed). The admin gets a bell, and you get one when it is fixed.`}
        ${closed.length > 0 && html` <span className="mt-closed">${closed.length} room${closed.length > 1 ? 's' : ''} closed for repairs: ${closed.map(r => r.name).join(', ')}</span>`}</p>
    </div>

    <div className="mt-board">
      ${cols.map((col, k) => html`<section key=${col.s} className=${'card mt-col c-' + col.tone} aria-label=${col.l}>
        <h2 className="mt-h" title=${col.why}><i className=${'rmg-dot ' + col.tone} aria-hidden="true"></i>${col.l} <span className="rp-n">${col.list.length}</span></h2>
        ${col.list.length
          ? html`<ol className="mt-list">${col.list.map((m, i) => Card(m, i, pgs[k]))}</ol>${pgs[k].node}`
          : html`<p className="mt-empty hint">${col.s === 'Open' ? (adm ? 'No new reports from employees.' : 'Nothing waiting. Use Report issue when something breaks.') : col.s === 'In Progress' ? 'No repair is being worked on.' : 'No fixed repairs yet.'}</p>`}
      </section>`)}
    </div>
    ${det && Details(det)}
    ${node}
  <//>`;
}
