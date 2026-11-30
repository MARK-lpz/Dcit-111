// Guest page: rooms and rates with live availability.
import { html, useState } from '../../lib/react.js';
import { Ic, RoomImg, Page } from '../../components/index.js';
import { money, fmtD, telHref } from '../../lib/format.js';
import { mediaUrl } from '../../lib/media.js';
import { roomPhotos, roomFacts } from '../../lib/amenities.js';
import RoomGallery from './RoomGallery.js';

// Badge and line of text for a room's availability.
export const availability = r => {
  if (r.status === 'Maintenance') return { tone: 'bad', badge: 'Under maintenance', text: 'Under maintenance' };
  if (!r.bookable) return { tone: 'warn', badge: 'Fully booked', text: 'Fully booked · all ' + r.beds + ' units taken' };
  return { tone: 'ok', badge: 'Available', text: r.free + ' of ' + r.beds + ' units free' };
};

// Shown instead of reservation buttons/forms when the admin switched online reservations off.
export const ClosedNotice = ({ s }) => html`<div className="card notice warn-n" role="status">
  <${Ic} n="clock"/>
  <div>
    <strong>Online reservations are closed right now.</strong>
    <p>Please call or message us and the front desk will help you book.</p>
    <div className="row">
      ${s.phone && html`<a className="btn sm" href=${telHref(s.phone)}><${Ic} n="phone" s=${16}/> ${s.phone}</a>`}
      ${s.email && html`<a className="btn sm ghost" href=${'mailto:' + s.email}><${Ic} n="mail" s=${16}/> ${s.email}</a>`}
      <a className="btn sm ghost" href="#/contact"><${Ic} n="msg" s=${16}/> Send a message</a>
    </div>
  </div>
</div>`;

function Notices({ ann }) {
  const [all, setAll] = useState(false);
  if (!ann.length) return null;
  const list = all ? ann : ann.slice(0, 2);
  return html`<section className="card notice" aria-label="Announcements">
    <${Ic} n="mega"/>
    <div>
      ${list.map(a => html`<article key=${a.id} className="ann">
        <div className="row"><strong>${a.title}</strong><span className="hint">${fmtD(a.date)}</span></div>
        <p>${a.body}</p>
      </article>`)}
      ${ann.length > 2 && html`<button type="button" className="lnk" onClick=${() => setAll(!all)}>
        ${all ? 'Show fewer' : 'Show all ' + ann.length + ' announcements'}
      </button>`}
    </div>
  </section>`;
}

export default function RoomListing({ pub, go, q }) {
  const s = pub.settings;
  // Photos that failed to load (e.g. after restoring a backup on another computer) fall back to the illustration.
  const [bad, setBad] = useState({});
  // The room whose gallery is open (#/rooms?room=R1 opens it directly, e.g. from the home page).
  const [view, setView] = useState((q && q.room) || null);
  const close = () => {
    setView(null);
    if (q && q.room) history.replaceState(null, '', '#/rooms');
  };
  const shown = view && pub.rooms.find(r => r.id === view);
  const online = s.online !== false;

  return html`<${Page} title="Rooms & rates"
    sub="See our rooms, prices and free units. Reserve online in a minute — no account needed.">
    <${Notices} ann=${pub.ann || []}/>
    ${!online && html`<${ClosedNotice} s=${s}/>`}
    ${!pub.rooms.length && html`<div className="card"><p className="note" style=${{ margin: 0 }}>No rooms are listed yet.</p></div>`}
    <div className="grid rooms">
      ${pub.rooms.map((r, i) => {
        const a = availability(r);
        const can = online && r.bookable;
        const ph = roomPhotos(r);
        const cover = ph[0];
        const nPh = ph.length;
        return html`<article className="card rc" key=${r.id}>
          <button type="button" className="rc-open" aria-label=${'Photos and details of ' + r.name} onClick=${() => setView(r.id)}>
            ${cover && !bad[r.id]
              ? html`<img className="rc-photo" src=${mediaUrl(cover)} alt="" loading="lazy"
                  onError=${() => setBad(b => ({ ...b, [r.id]: true }))}/>`
              : html`<${RoomImg} i=${i} priv=${r.beds < 3}/>`}
            <span className="rc-chip"><${Ic} n="image" s=${14}/>${nPh > 1 ? nPh + ' photos' : 'View room'}</span>
          </button>
          <div className="b">
            <div className="row between">
              <h3><button type="button" className="rc-name" onClick=${() => setView(r.id)}>${r.name}</button></h3>
              <span className=${'badge ' + a.tone}>${a.badge}</span>
            </div>
            <ul className="facts-row">${roomFacts(r).map(([ic, t]) => html`<li key=${t}><${Ic} n=${ic} s=${14}/>${t}</li>`)}</ul>
            <p style=${{ color: 'var(--mut)', margin: '4px 0 10px', fontSize: 14 }}>${r.desc}</p>
            <div className="price">${money(r.rate)} <small>/ night</small></div>
            ${+r.mrate > 0 && html`<p style=${{ margin: '2px 0 0', fontSize: 13 }}>
              or <b>${money(r.mrate)}</b> <span style=${{ color: 'var(--mut)' }}>/ month (30 nights)</span>
            </p>`}
            <p style=${{ margin: '8px 0 12px', fontSize: 13 }}>
              <span className="row" style=${{ gap: 6 }}><${Ic} n="bed" s=${16}/>${a.text}</span>
            </p>
            <button className="btn" disabled=${!can} style=${{ width: '100%' }} onClick=${() => go('reserve', { room: r.id })}>
              ${!online ? 'Reservations closed' : r.bookable ? 'Reserve' : 'Not available'}
            </button>
          </div>
        </article>`;
      })}
    </div>
    ${shown && html`<${RoomGallery} key=${shown.id} r=${shown} idx=${pub.rooms.indexOf(shown)} online=${online} go=${go} onClose=${close}
      fees=${s.fees || []} others=${pub.rooms.filter(x => x.id !== shown.id)} onOpen=${id => setView(id)}/>`}
  <//>`;
}
