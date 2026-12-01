// Guest page: online reservation form and its confirmation.
import { html, useState, useEffect } from '../../lib/react.js';
import { Ic, Page, RoomImg } from '../../components/index.js';
import { money, today, addDays, fmtD, fmtTime, nights } from '../../lib/format.js';
import { stayAmount, stayParts } from '../../lib/data.js';
import { mediaUrl } from '../../lib/media.js';
import { roomPhotos } from '../../lib/amenities.js';
import { api } from '../../lib/api.js';
import { ClosedNotice } from './RoomListing.js';
import { rememberRes } from './Status.js';

// Same rule as the server: an email address or a phone number.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+0-9][0-9\s()-]{6,19}$/;
export const contactOk = s => EMAIL.test(s) || PHONE.test(s);

// Copies text; falls back to a hidden textarea where the Clipboard API is missing (e.g. plain http).
const copyText = async text => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const t = document.createElement('textarea');
      t.value = text;
      t.setAttribute('readonly', '');
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      return ok;
    } catch {
      return false;
    }
  }
};

export function Done({ done, s, go, again, say }) {
  const copy = async () => {
    say(await copyText(done.ref) ? 'Reference number copied' : 'Could not copy – please write the number down');
  };
  return html`<div className="card refcard" role="status">
    <h2><${Ic} n="check"/> Reservation sent</h2>
    <p className="note">Your reference number</p>
    <div className="refno mono">${done.ref}</div>
    <button type="button" className="btn ghost sm" onClick=${copy}><${Ic} n="copy" s=${16}/> Copy</button>
    <p style=${{ margin: '14px 0 0' }}><b>${done.room}</b> · ${fmtD(done.date)} → ${fmtD(done.out || addDays(done.date, 1))}${done.beds > 1 ? ' · ' + done.beds + ' units' : ''}</p>
    ${done.total > 0 && html`<p className="hint" style=${{ margin: '2px 0 0' }}>Estimated total ${money(done.total)} · paid at the front desk</p>`}
    <p className="hint" style=${{ marginTop: 2 }}>Keep this number. You need it to check your status and when you arrive.</p>

    <h3>What happens next</h3>
    <ol className="steps">
      <li>The front desk reviews your request. Until then the status is <b>Pending</b>.</li>
      <li>Check the status any time with your reference number. It changes to <b>Approved</b> or <b>Declined</b>.</li>
      <li>Once approved, bring your reference number on your move-in date${s.cin ? ' (check-in from ' + fmtTime(s.cin) + ')' : ''}. Payment is arranged with the front desk.</li>
    </ol>
    ${done.saved
      ? html`<p className="hint">This reservation is also saved on this device under Check status.</p>`
      : html`<p className="hint warn-t">This browser does not allow saving it on this device, so please write the number down.</p>`}
    <div className="row" style=${{ marginTop: 12 }}>
      <button type="button" className="btn" onClick=${() => go('status', { ref: done.ref })}><${Ic} n="search" s=${16}/> Check status</button>
      <button type="button" className="btn ghost" onClick=${again}>New reservation</button>
    </div>
  </div>`;
}

const QUICK = [['1 night', 1], ['1 week', 7], ['1 month', 30]];

// Guest reservation: pick a room from photo cards, then the dates, beds and your details. The ticket on the
// right fills in as you go and shows the estimated total (same price rule as the bill).
export default function Reserve({ pub, q, go, say, reload }) {
  const s = pub.settings;
  const online = s.online !== false;
  const t = pub.today || today();
  // Booking limits set by the admin (the server checks them too).
  const L = { ahead: 180, maxNights: 365, units: 4, ...(s.limits || {}) };
  const max = addDays(t, L.ahead);
  const rooms = pub.rooms.filter(r => r.bookable);
  const fresh = () => ({
    name: '', contact: '', note: '', beds: 1,
    room: rooms.some(r => r.id === q.room) ? q.room : '', date: t, out: addDays(t, 1),
  });

  const [v, setV] = useState(fresh);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);
  const set = k => e => {
    const x = e.target.value;
    setV(o => ({ ...o, [k]: x }));
  };

  // A Reserve button elsewhere was clicked while this page was open.
  useEffect(() => {
    if (q.room && rooms.some(r => r.id === q.room)) setV(o => ({ ...o, room: q.room }));
  }, [q.room]);

  const room = pub.rooms.find(r => r.id === v.room);
  const roomGone = v.room && !(room && room.bookable);
  const maxBeds = room && room.bookable ? Math.max(1, Math.min(L.units, Number(room.free || 1))) : 1;
  const beds = Math.min(Math.max(1, Number(v.beds) || 1), maxBeds);
  const datesOk = v.date && v.out && v.out > v.date;
  const n = datesOk ? nights(v.date, v.out) : 0;
  const per = room && datesOk ? stayAmount(room, v.date, v.out) : 0;
  const total = per * beds;

  const pickRoom = r => setV(o => ({ ...o, room: r.id, beds: Math.min(Number(o.beds) || 1, Math.max(1, Math.min(L.units, Number(r.free || 1)))) }));
  const setDate = e => {
    const d = e.target.value;
    setV(o => ({ ...o, date: d, out: o.out && o.out > d && o.out <= addDays(d, L.maxNights) ? o.out : addDays(d, 1) }));
  };
  const setNights = k => setV(o => ({ ...o, out: addDays(o.date || t, Math.min(k, L.maxNights)) }));
  const step = d => setV(o => ({ ...o, beds: Math.min(maxBeds, Math.max(1, beds + d)) }));

  const submit = async e => {
    e.preventDefault();
    const body = { name: v.name.trim(), contact: v.contact.trim(), room: v.room, date: v.date, out: v.out, beds, note: v.note.trim() };
    if (!body.room || roomGone) return setErr('Please choose a room.');
    if (!body.date || body.date < t || body.date > max) return setErr('Online reservations open up to ' + L.ahead + ' days ahead. Choose a move-in date on or before ' + fmtD(max) + '.');
    if (!datesOk) return setErr('Choose a check-out date after the move-in date.');
    if (body.out > addDays(body.date, L.maxNights)) return setErr('A stay can be at most ' + L.maxNights + ' nights. Choose an earlier check-out date.');
    if (body.name.length < 2) return setErr('Enter your full name.');
    if (!contactOk(body.contact)) return setErr('Enter a valid phone number or email.');
    setErr('');
    setBusy(true);
    try {
      const r = await api('POST', '/public/res', body);
      const saved = rememberRes({ ref: r.ref, room: r.room, date: r.date, name: body.name });
      setDone({ ...r, saved, total });
      window.scrollTo(0, 0);
    } catch (x) {
      setErr(x.message);
      // Free beds may have changed since the page was loaded.
      if (x.status === 409) reload();
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return html`<${Page} title="Reservation form">
      <div style=${{ maxWidth: 560 }}>
        <${Done} done=${done} s=${s} go=${go} say=${say} again=${() => { setDone(null); setV(fresh()); }}/>
      </div>
    <//>`;
  }

  if (!online) return html`<${Page} title="Reservation form"><div style=${{ maxWidth: 640 }}><${ClosedNotice} s=${s}/></div><//>`;

  const cover = room && roomPhotos(room)[0];
  return html`<${Page} title="Reservation form">
    <form className="bk" onSubmit=${submit} noValidate>
      <div className="bk-main">
        <section className="card bk-sec" aria-labelledby="bk1">
          <h2 id="bk1"><span className="bk-n">1</span> Choose your room</h2>
          ${!rooms.length && html`<p className="err">Sorry, every room is fully booked or under maintenance right now. Please check again later or contact us.</p>`}
          <div className="bk-rooms" role="radiogroup" aria-labelledby="bk1">
            ${pub.rooms.map((r, i) => {
              const ph = roomPhotos(r)[0];
              const on = v.room === r.id && r.bookable;
              const shut = r.status === 'Maintenance';
              const free = shut ? 0 : Math.max(0, Math.min(r.beds, Number(r.free || 0)));
              return html`<button key=${r.id} type="button" role="radio" aria-checked=${on} disabled=${!r.bookable}
                className=${'bk-room' + (on ? ' on' : '')} onClick=${() => pickRoom(r)}>
                <span className="bk-ph">${ph ? html`<img src=${mediaUrl(ph)} alt="" loading="lazy"/>` : html`<${RoomImg} i=${i} priv=${r.beds < 3}/>`}
                  ${on && html`<span className="bk-tick"><${Ic} n="check" s=${16}/></span>`}</span>
                <span className="bk-rb">
                  <b>${r.name}</b>
                  <span className="bk-rate">${money(r.rate)} <small>/ night</small></span>
                  <span className="bk-free"><span className="gal-wins" aria-hidden="true">
                    ${Array.from({ length: Math.min(r.beds, 8) }, (_, k) => html`<i key=${k} className=${shut ? 'wsh' : k < free ? 'lit' : ''}/>`)}
                  </span>${shut ? 'Under maintenance' : r.bookable ? free + ' of ' + r.beds + ' free' : 'Fully booked'}</span>
                </span>
              </button>`;
            })}
          </div>
          ${roomGone && html`<p className="help warn-t">The room you picked is no longer available. Please choose another one.</p>`}
        </section>

        <section className="card bk-sec" aria-labelledby="bk2">
          <h2 id="bk2"><span className="bk-n">2</span> When and how many</h2>
          <div className="bk-dates">
            <label>Move-in
              <input type="date" required min=${t} max=${max} value=${v.date} onChange=${setDate}/>
            </label>
            <span className="bk-arrow" aria-hidden="true"><${Ic} n="arrow"/></span>
            <label>Check-out
              <input type="date" required min=${v.date ? addDays(v.date, 1) : t} max=${v.date ? addDays(v.date, L.maxNights) : max} value=${v.out} onChange=${set('out')}/>
            </label>
          </div>
          <div className="bk-quick" role="group" aria-label="Quick stay length">
            ${QUICK.filter(([, k]) => k <= L.maxNights).map(([l, k]) => html`<button key=${k} type="button" aria-pressed=${n === k} onClick=${() => setNights(k)}>${l}</button>`)}
            <span className="hint">${n ? n + ' night' + (n === 1 ? '' : 's') : 'Pick a check-out date'}</span>
          </div>
          <p className="hint bk-limits">Book up to ${L.ahead} days ahead · stays of up to ${L.maxNights} nights · up to ${L.units} unit${L.units === 1 ? '' : 's'} per request.</p>
          <div className="bk-beds">
            <div><b>Units</b><span className="hint">One unit per person: for you and friends or family in the same room${room ? ' · up to ' + maxBeds : ''}.</span></div>
            <div className="bk-step">
              <button type="button" className="ibtn" aria-label="One unit less" disabled=${beds <= 1} onClick=${() => step(-1)}>−</button>
              <output aria-live="polite">${beds}</output>
              <button type="button" className="ibtn" aria-label="One unit more" disabled=${beds >= maxBeds} onClick=${() => step(1)}>+</button>
            </div>
          </div>
        </section>

        <section className="card bk-sec" aria-labelledby="bk3">
          <h2 id="bk3"><span className="bk-n">3</span> About you</h2>
          <div className="bk-two">
            <label>Full name
              <input required autoComplete="name" maxLength="80" value=${v.name} onChange=${set('name')}/>
            </label>
            <label>Phone or email
              <input required autoComplete="tel" maxLength="120" placeholder="0917 123 4567 or you@email.com" value=${v.contact} onChange=${set('contact')}/>
              <span className="help">The front desk uses this to reach you.</span>
            </label>
          </div>
          <label>Message for the front desk <span className="hint">(optional)</span>
            <textarea maxLength="500" rows="3" placeholder="e.g. Arriving late, around 11 PM · Lower bunk please" value=${v.note} onChange=${set('note')}/>
          </label>
        </section>
      </div>

      <aside className="bk-ticket" aria-label="Your stay">
        <div className="tk-head"><span>Your stay</span><b>${s.name || 'Tuluyan Inn'}</b></div>
        <div className="tk-room">
          ${cover ? html`<img src=${mediaUrl(cover)} alt=""/>` : html`<span className="tk-ph"><${Ic} n="bed"/></span>`}
          <div><b>${room && !roomGone ? room.name : 'No room chosen yet'}</b>
            <span>${room && !roomGone ? money(room.rate) + ' / night' : 'Choose a room in step 1'}</span></div>
        </div>
        <dl className="tk-facts">
          <div><dt>Move-in</dt><dd>${v.date ? fmtD(v.date) : '–'}</dd></div>
          <div><dt>Check-out</dt><dd>${datesOk ? fmtD(v.out) : '–'}</dd></div>
          <div><dt>Nights</dt><dd>${n || '–'}</dd></div>
          <div><dt>Units</dt><dd>${beds}</dd></div>
        </dl>
        <div className="tk-cut" aria-hidden="true"/>
        <div className="tk-total">
          <span>Estimated total</span>
          <b className="mono">${room && datesOk && !roomGone ? money(total) : '–'}</b>
          ${room && datesOk && !roomGone && html`<small>${stayParts(room, v.date, v.out).join(' + ')}${beds > 1 ? ' · × ' + beds + ' units' : ''}</small>`}
        </div>
        ${(v.name.trim() || v.contact.trim()) && html`<p className="tk-who"><${Ic} n="user" s=${15}/> ${[v.name.trim(), v.contact.trim()].filter(Boolean).join(' · ')}</p>`}
        <p className="err" role="alert">${err}</p>
        <button className="btn" disabled=${busy || !rooms.length}>${busy ? 'Sending…' : 'Send reservation'} ${!busy && html`<${Ic} n="arrow" s=${16}/>`}</button>
        <p className="hint">Sending a request is free. You pay at the front desk once it is approved.</p>
      </aside>
    </form>
  <//>`;
}
