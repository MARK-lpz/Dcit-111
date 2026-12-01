// Guest inquiries (both roles): questions sent from the guest Contact page, shown as an inbox.
// Left: the list (Waiting / Answered / Spam). Right: the message and what to do with it.
//  - "I'm replying" tells everyone else who is handling the guest, so nobody calls the same guest twice.
//  - "Book this guest" turns the inquiry into a booking (admin: approved at once; employee: a request to the admin).
//  - Spam moves junk or rude messages out of the Waiting list and the counts; the admin can delete them.
import { html, useState } from '../../lib/react.js';
import { Ic, Page, Btn, useModal, usePage, ask } from '../../components/index.js';
import { fmtD, fmtDT, relTime, today, addDays, money, nights } from '../../lib/format.js';
import { stayAmount, activeStay, roomName, unitPlace, freeUnitsFor, isLate, limitsOf } from '../../lib/data.js';
import { act } from '../../lib/api.js';

const TABS = [
  ['Waiting', q => !q.ans_by && !q.spam],
  ['Answered', q => !!q.ans_by && !q.spam],
  ['Spam', q => !!q.spam],
];

// Common rude words (Filipino and English). Only shows a hint; staff decide whether it is spam.
const RUDE = /\b(putang ?ina|tang ?ina|gago|bobo|tanga|ulol|tarantado|pakyu|fuck|shit|bitch|asshole)/i;

// Days since the inquiry was sent: 0 = today.
const ageDays = d => Math.max(0, Math.round((Date.parse(today()) - Date.parse(d)) / 864e5) || 0);
const ageLabel = d => { const n = ageDays(d); return n === 0 ? 'today' : n === 1 ? '1 day' : n + ' days'; };

// Phone digits or lower-case email, so "0917-123 4567" and "09171234567" match.
const key = s => { const x = String(s || '').trim().toLowerCase(); return x.includes('@') ? x : x.replace(/\D+/g, ''); };

// Reservations and stays of the same guest (same phone or email).
function knownGuest(db, q) {
  const k = key(q.contact);
  if (!k || k.length < 5) return { res: [], stay: null, past: false };
  const res = db.res.filter(r => r.ref !== q.res && key(r.contact) === k).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const tids = new Set((db.tenants || []).filter(t => key(t.email) === k || key(t.phone) === k).map(t => t.id));
  const stays = db.allocs.filter(a => tids.has(a.tid));
  return { res, stay: stays.find(activeStay) || null, past: stays.some(a => a.status === 'Checked Out') };
}

export default function Inquiries(c) {
  const { db, role, user } = c;
  const [sm, node] = useModal();
  const [tab, setTab] = useState('Waiting');
  const [selId, setSelId] = useState(() => (c.sel && c.sel.inq) || '');
  const [qx, setQx] = useState('');
  const adm = role === 'admin';
  const me = String(user && user.id);
  const other = adm ? 'employees' : 'the admin';

  const counts = Object.fromEntries(TABS.map(([t, f]) => [t, db.inq.filter(f).length]));
  const needle = qx.trim().toLowerCase();
  const rows = db.inq
    .filter(TABS.find(t => t[0] === tab)[1])
    .filter(q => !needle || [q.name, q.contact, q.msg, q.topic].some(s => String(s || '').toLowerCase().includes(needle)))
    // Waiting: oldest first (who has waited longest). Others: newest first.
    .sort((a, b) => (tab === 'Waiting' ? 1 : -1) * String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
  const picked = rows.find(q => q.id === selId);
  const pg = usePage(rows.length, { reset: tab + '|' + qx });
  const cur = picked || rows[pg.start] || null;

  const pickTab = t => { setTab(t); setSelId(''); };

  // ----- actions -----
  const claim = (q, on) => ask(sm, on
    ? { title: 'Reply to ' + q.name + '?', note: 'Everyone sees that you are replying, so no one answers twice. Mark it answered when you are done.', cta: "I'm replying" }
    : { title: q.claim_by && String(q.claim_id) !== me ? 'Take this off ' + q.claim_by + '?' : 'Let go of ' + q.name + '?', note: 'Anyone can reply to ' + q.name + ' again.', cta: 'Let go' },
  () => act(c, 'PUT', '/inq/' + q.id, { claim: on },
    on ? 'You are replying to ' + q.name + ' · others can see it' : 'Let go · anyone can reply to ' + q.name));
  const spam = (q, on) => ask(sm, on
    ? { title: 'Move ' + q.name + '’s message to Spam?', note: 'It leaves the Waiting list and no one is asked to reply. You can move it back from Spam.', cta: 'Move to Spam', danger: true }
    : { title: 'Not spam?', note: q.name + '’s message goes back to Waiting so someone can reply.', cta: 'Move back' },
  () => act(c, 'PUT', '/inq/' + q.id, { spam: on }, on ? 'Moved to Spam' : 'Moved back to Waiting'));
  const undo = q => ask(sm, { title: 'Mark as not answered?', note: q.name + '’s inquiry goes back to Waiting.', cta: 'Undo answered' },
    () => act(c, 'PUT', '/inq/' + q.id, { answered: false }, 'Marked as not answered'));
  const answer = q => sm({
    title: 'Mark as answered',
    note: 'You replied to ' + q.name + ' (' + q.contact + '). ' + (adm ? 'Employees are' : 'The admin is') + ' notified so nobody replies twice.',
    fields: [{ k: 'note', l: 'What did you tell them? (optional)', t: 'textarea', opt: 1, ph: 'e.g. Called her: a bed is free from Jan 5, she will reserve online.' }],
    cta: 'Mark answered',
    onSave: async v => {
      if (await act(c, 'PUT', '/inq/' + q.id, { answered: true, note: String(v.note || '').trim() }, 'Marked answered · ' + other + ' notified')) sm(null);
    },
  });
  const remove = q => sm({
    title: 'Remove this inquiry?',
    note: 'From ' + q.name + '. This cannot be undone.',
    cta: 'Delete', danger: true,
    onSave: async () => { if (await act(c, 'DELETE', '/inq/' + q.id, undefined, 'Inquiry removed')) sm(null); },
  });
  const clearSpam = () => sm({
    title: 'Delete all spam?',
    note: counts.Spam + ' inquir' + (counts.Spam === 1 ? 'y' : 'ies') + ' marked as spam will be deleted. This cannot be undone.',
    cta: 'Delete all', danger: true,
    onSave: async () => { if (await act(c, 'DELETE', '/inq/spam', undefined, 'Spam deleted')) sm(null); },
  });

  // Rooms and their units free on every night of the chosen dates (no double booking).
  const bookable = db.rooms.filter(r => r.status !== 'Maintenance');
  const freeOn = (r, v) => (v.date && v.out && v.out > v.date ? freeUnitsFor(db, r, v.date, v.out).length : 0);
  const book = q => sm({
    title: 'Book ' + q.name,
    note: adm
      ? 'Creates the stay and its bill right away (approved), and marks this inquiry answered. Employees see the new arrival.'
      : 'Sends a booking request to the admin and marks this inquiry answered. Once approved, the stay appears in Allocation.',
    wide: true,
    cols: ['Guest', 'Stay'],
    fields: [
      { k: 'name', l: 'Guest name', auto: 'off', side: 'L' },
      { k: 'contact', l: 'Phone or email', side: 'L' },
      { k: 'room', l: 'Room', t: 'select', o: v => bookable.map(r => { const f = freeOn(r, v); return [r.id, r.name + ' (' + (f ? f + ' free on these dates' : 'fully booked on these dates') + ' · ' + money(r.rate) + '/night)']; }), side: 'R' },
      { k: 'date', l: 'Check-in', t: 'date', min: today(), side: 'R', row: 'dates' },
      { k: 'out', l: 'Check-out', t: 'date', min: addDays(today(), 1), side: 'R', row: 'dates' },
      { k: 'beds', l: 'Units', t: 'number', min: 1, max: 26, step: 1, help: 'One unit per person.', side: 'R' },
      { k: 'note', l: adm ? 'Note (optional)' : 'Note for the admin (optional)', t: 'textarea', opt: 1, rows: 3, side: 'L' },
    ],
    init: { name: q.name, contact: q.contact, beds: 1, date: today(), out: addDays(today(), 1),
      note: 'From a guest inquiry: ' + (q.msg.length > 120 ? q.msg.slice(0, 120) + '…' : q.msg) },
    extra: v => {
      const rm = bookable.find(r => r.id === v.room);
      const ok = v.date && v.out && v.out > v.date;
      if (!bookable.length) return html`<p className="hint" style=${{ color: 'var(--bad)' }}>Every room is under maintenance right now.</p>`;
      if (!rm || !ok) return html`<p className="hint" style=${{ marginTop: -4 }}>${ok ? 'Choose a room to see the estimate.' : 'Check-out must be after check-in.'}</p>`;
      const n = Math.max(1, Math.floor(+v.beds || 1));
      return html`<div className="card" style=${{ background: 'var(--pri2)', borderColor: 'transparent', marginBottom: 12 }}>
        <div className="row" style=${{ justifyContent: 'space-between' }}><span style=${{ color: 'var(--mut)', fontSize: 13 }}>Estimated bill</span>
          <b className="mono">${money(stayAmount(rm, v.date, v.out) * n)}</b></div>
        <div className="hint">${nights(v.date, v.out)} night(s) in ${rm.name}${n > 1 ? ' × ' + n + ' units' : ''}</div>
        ${n > freeOn(rm, v) && html`<div style=${{ color: 'var(--bad)', fontSize: 13 }}>${freeOn(rm, v) ? 'Only ' + freeOn(rm, v) + ' unit(s) free in this room on these dates.' : 'This room is fully booked on these dates.'}</div>`}
      </div>`;
    },
    cta: adm ? 'Book now' : 'Send to admin',
    onSave: async v => {
      if (!(v.out > v.date)) return c.say('Check-out must be after check-in');
      const rm = bookable.find(r => r.id === v.room);
      if (rm && freeOn(rm, v) < Math.max(1, Math.floor(+v.beds || 1))) return c.say(rm.name + ' does not have enough units free on all of those nights');
      const body = { inq: q.id, name: String(v.name || '').trim(), contact: String(v.contact || '').trim(), room: v.room,
        beds: String(Math.max(1, Math.floor(+v.beds || 1))), date: v.date, out: v.out, note: String(v.note || '').trim() };
      const r = await act(c, 'POST', '/res', body, adm ? 'Booked · the stay is in Allocation' : 'Booking request sent · the admin is notified');
      if (r) sm(null);
    },
  });

  // ----- list item -----
  const Item = (q, i) => {
    const rude = RUDE.test(q.msg);
    const late = tab === 'Waiting' && isLate(db, 'inq', q.id);
    return html`<li key=${q.id} className=${pg.node && !pg.on(i) ? 'pg-off' : undefined}>
      <button type="button" className=${'ib-item' + (!q.ans_by && !q.spam ? ' unread' : '')} aria-current=${cur && cur.id === q.id ? 'true' : undefined}
        onClick=${() => setSelId(q.id)}>
        <span className="ib-top"><strong>${q.name}</strong>
          <span className=${'ib-age' + (late ? ' late' : '')} title=${late ? 'No answer after ' + limitsOf(db).inqHours + ' h' : undefined}>${late ? 'Overdue · ' : ''}${tab === 'Waiting' ? ageLabel(q.date) : fmtD(q.date)}</span></span>
        <span className="ib-snip">${q.topic && html`<span className="inq-topic">${q.topic}</span>`}${q.msg}</span>
        ${(q.claim_by || q.ans_by || q.res || rude) && html`<span className="ib-tags">
          ${q.claim_by && html`<span className="ib-tag inf"><${Ic} n="pen" s=${12}/>${q.claim_id === me ? 'You are replying' : q.claim_by + ' is replying'}</span>`}
          ${q.ans_by && !q.res && html`<span className="ib-tag ok"><${Ic} n="check" s=${12}/>${q.ans_by}</span>`}
          ${q.res && html`<span className="ib-tag ok"><${Ic} n="bed" s=${12}/>Booked ${q.res}</span>`}
          ${rude && !q.spam && html`<span className="ib-tag bad">Possibly rude</span>`}
        </span>`}
      </button>
    </li>`;
  };

  // ----- the open message -----
  const View = q => {
    const known = knownGuest(db, q);
    const rude = RUDE.test(q.msg);
    const waiting = !q.ans_by && !q.spam;
    const mine = q.claim_id === me;
    const takenByOther = waiting && q.claim_by && !mine;
    const canUndo = adm || q.ans_id === me;
    const lastRes = known.res[0];

    return html`<article className="ib-msg" aria-label=${'Inquiry from ' + q.name}>
      <header className="ib-head">
        <button type="button" className="btn ghost sm ib-back" onClick=${() => setSelId('')}><${Ic} n="arrow" s=${14}/> All inquiries</button>
        <div className="ib-who">
          <span className="ib-av" aria-hidden="true">${String(q.name || '?').trim().charAt(0).toUpperCase()}</span>
          <div><h2>${q.name}</h2><div className="hint">${q.contact}</div></div>
        </div>
        <div className="ib-when">${fmtD(q.date)}${waiting && html`<span className=${'ib-age' + (isLate(db, 'inq', q.id) ? ' late' : '')}> · ${isLate(db, 'inq', q.id) ? 'overdue, ' : ''}waiting ${ageLabel(q.date)}</span>`}</div>
      </header>

      <div className="ib-thread">
        <div className="ib-bub guest">
          ${q.topic && html`<span className="inq-topic">${q.topic}</span>`}
          <p>${q.msg}</p>
        </div>
        ${rude && !q.spam && html`<p className="ib-warn bad"><${Ic} n="shield" s=${14}/> This message looks rude. If it is not a real question, mark it as spam.</p>`}
        ${q.ans_by && html`<div className="ib-bub staff">
          <span className="ib-by"><${Ic} n="check" s=${12}/> Answered by ${q.ans_by} · ${fmtDT(q.ans_at)}</span>
          ${q.ans_note ? html`<p>${q.ans_note}</p>` : html`<p className="hint">No note.</p>`}
        </div>`}
        ${q.spam && html`<p className="ib-warn"><${Ic} n="x" s=${14}/> Marked as spam by ${q.spam_by || 'staff'}. It is not counted as waiting.</p>`}
      </div>

      ${(known.res.length || known.stay || known.past) && html`<div className="ib-known">
        <${Ic} n="user" s=${16}/>
        <div><b>Known guest</b>
          <div className="hint">
            ${known.stay && html`<span>${known.stay.status === 'Checked In' ? 'Staying now' : 'Reserved'}: ${unitPlace(db, known.stay.room, known.stay.bed)} (${fmtD(known.stay.in)} → ${fmtD(known.stay.out)}). </span>`}
            ${lastRes && html`<span>Reservation <span className="mono">${lastRes.ref}</span> · ${lastRes.status} · ${roomName(db, lastRes.room)}, ${fmtD(lastRes.date)}${known.res.length > 1 ? ' (+' + (known.res.length - 1) + ' more)' : ''}. </span>`}
            ${!known.stay && !lastRes && known.past && html`<span>Stayed here before.</span>`}
          </div>
        </div>
        <${Btn} c="ghost" onClick=${() => c.go('allocation')}>Open<//>
      </div>`}

      ${q.res && html`<div className="ib-known ok"><${Ic} n="bed" s=${16}/><div><b>Booked as <span className="mono">${q.res}</span></b>
        <div className="hint">Made from this inquiry. See it under Reservations in Allocation.</div></div>
        <${Btn} c="ghost" onClick=${() => c.go('allocation')}>Open<//></div>`}

      ${waiting && html`<div className=${'ib-claim' + (q.claim_by ? (mine ? ' mine' : ' other') : '')}>
        ${!q.claim_by && html`<span>Nobody is replying yet.</span>`}
        ${mine && html`<span><b>You are replying</b> · since ${relTime(q.claim_at)}. Others can see it.</span>`}
        ${takenByOther && html`<span><b>${q.claim_by} is replying</b> · since ${relTime(q.claim_at)}. Leave it to them.</span>`}
      </div>`}

      <div className="ib-acts">
        ${waiting && !q.claim_by && html`<${Btn} onClick=${() => claim(q, true)}><${Ic} n="pen" s=${14}/> I'm replying<//>`}
        ${waiting && !takenByOther && html`<${Btn} c=${mine ? '' : 'ghost'} onClick=${() => answer(q)}><${Ic} n="check" s=${14}/> Mark answered<//>`}
        ${!q.spam && !q.res && !takenByOther && html`<${Btn} c="ghost" onClick=${() => book(q)}><${Ic} n="bed" s=${14}/> Book this guest<//>`}
        ${waiting && mine && html`<${Btn} c="ghost" onClick=${() => claim(q, false)}>Let go<//>`}
        ${takenByOther && adm && html`<${Btn} c="ghost" onClick=${() => claim(q, false)}>Take it off ${q.claim_by}<//>`}
        ${waiting && !takenByOther && html`<${Btn} c="ghost" onClick=${() => spam(q, true)}>Spam<//>`}
        ${q.spam && html`<${Btn} onClick=${() => spam(q, false)}>Not spam<//>`}
        ${q.ans_by && canUndo && html`<${Btn} c="ghost" onClick=${() => undo(q)}>Undo answered<//>`}
        ${adm && html`<${Btn} c="ghost danger" onClick=${() => remove(q)}>Remove<//>`}
      </div>
    </article>`;
  };

  return html`<${Page} title="Guest Inquiries"
    sub=${'Questions from the guest Contact page. Tap "I\'m replying" before you call or email, then mark it answered so ' + other + ' know.'}>
    <div className=${'card inbox' + (picked ? ' open' : '')}>
      <div className="ib-list">
        <div className="tabs" role="group" aria-label="Filter inquiries">
          ${TABS.map(([t]) => html`<button key=${t} aria-pressed=${tab === t} onClick=${() => pickTab(t)}>${t} (${counts[t]})</button>`)}
        </div>
        <label className="ib-search"><${Ic} n="search" s=${15}/>
          <input type="search" value=${qx} onInput=${e => setQx(e.target.value)} placeholder="Search name, contact or message" aria-label="Search inquiries"/>
        </label>
        ${tab === 'Spam' && adm && counts.Spam > 0 && html`<${Btn} c="ghost danger" onClick=${clearSpam}>Delete all spam (${counts.Spam})<//>`}
        ${rows.length
          ? html`<ul className="ib-items">${rows.map(Item)}</ul>${pg.node}`
          : html`<p className="ib-empty">${needle ? 'No inquiry matches your search.'
            : tab === 'Waiting' ? 'All caught up. No inquiry is waiting for a reply.'
            : tab === 'Spam' ? 'No spam.' : 'No answered inquiries yet.'}</p>`}
      </div>
      <div className="ib-view">
        ${cur ? View(cur) : html`<div className="ib-none"><${Ic} n="msg" s=${28}/><p>Pick an inquiry to read it.</p></div>`}
      </div>
    </div>
    ${node}
  <//>`;
}
