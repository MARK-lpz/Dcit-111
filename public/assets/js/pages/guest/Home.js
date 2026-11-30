// Guest home page: the showcase slideshow, then the inn at night. Every room is a part of the building and every
// bed a window, lit when that bed is free tonight (live from the server). Hover or tap a room for its price and a
// Reserve button. "About us" hangs beside the building as a signboard; the street below says how to find us.
// The About text is written by the admin in Settings → Home page; sensible wording is shown until then.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Ic } from '../../components/index.js';
import { money, fmtTime, telHref } from '../../lib/format.js';
import Showcase from './Showcase.js';
import { FACILITIES } from '../../lib/amenities.js';

const ICONS = ['bed', 'card', 'key', 'shield'];
const DEFAULT_POINTS = [
  { t: 'Clean, quiet rooms', d: 'Units in shared rooms and private rooms, cleaned every day.' },
  { t: 'Fair prices', d: 'Nightly rates, and a lower monthly rate for long stays.' },
  { t: 'Easy reservation', d: 'Reserve online in a minute, no account needed.' },
  { t: 'Friendly front desk', d: 'We are here from check-in to check-out.' },
];

// One part of the building: its windows (one per bed) and a name plate. The details card opens on hover, focus or tap.
// Pointing at a room shows its card; clicking (or tapping) pins it open until you click it again, click
// outside or press Esc. Leaving closes an unpinned card after a short pause, so the mouse can reach its buttons.
function Unit({ r, open, pinned, setHover, setPin, online, go }) {
  const shut = r.status === 'Maintenance';
  const free = shut ? 0 : Math.max(0, Math.min(r.beds, Number(r.free || 0)));
  const cols = r.beds <= 2 ? r.beds : r.beds <= 4 ? 2 : r.beds <= 9 ? 3 : 4;
  const state = shut ? 'Under maintenance' : !r.bookable ? 'Fully booked tonight' : free + ' of ' + r.beds + ' units free tonight';
  const can = online && r.bookable;
  const t = useRef(null);
  useEffect(() => () => clearTimeout(t.current), []);
  const enter = () => { clearTimeout(t.current); setHover(r.id); };
  const leave = () => { t.current = setTimeout(() => setHover(h => (h === r.id ? null : h)), 250); };
  const click = () => {
    clearTimeout(t.current);
    if (pinned) {
      setPin(null);
      setHover(null);
    } else {
      setPin(r.id);
    }
  };

  return html`<div className=${'unit' + (open ? ' open' : '') + (pinned ? ' pinned' : '') + (shut ? ' shut' : '')}
    onMouseEnter=${enter} onMouseLeave=${leave}>
    <button type="button" className="unit-face" aria-expanded=${open} aria-label=${r.name + ': ' + state + ', ' + money(r.rate) + ' per night'}
      onClick=${click} onFocus=${enter} onBlur=${leave}>
      <span className="panes" style=${{ '--cols': cols }}>
        ${Array.from({ length: r.beds }, (_, k) => html`<i key=${k} className=${k < free ? 'lit' : ''} style=${{ '--d': ((k * 1.7) % 5).toFixed(2) + 's' }}/>`)}
      </span>
      <span className="plate">${r.name}</span>
      <span className="unit-hint">${money(r.rate)} / night · <u>${pinned ? 'Close' : 'View'}</u></span>
    </button>
    ${open && html`<div className="unit-pop" role="group" aria-label=${r.name}>
      <b>${r.name}</b>
      <span className=${'unit-st st-' + (shut ? 'bad' : r.bookable ? 'ok' : 'warn')}>${state}</span>
      <span className="unit-price">${money(r.rate)} <small>/ night</small>${+r.mrate > 0 ? html`<small> · ${money(r.mrate)} / month</small>` : ''}</span>
      <button type="button" className="btn sm" disabled=${!can} onClick=${() => go('reserve', { room: r.id })}>
        ${!online ? 'Reservations closed' : can ? 'Reserve this room' : 'Not available'}
      </button>
      <button type="button" className="btn sm ghost" onClick=${() => go('rooms', { room: r.id })}><${Ic} n="image" s=${15}/> Photos & details</button>
    </div>`}
  </div>`;
}

// Shown until the admin writes the inn's own questions (Settings → Home page).
const defaultFaq = s => [
  { q: 'What time is check-in and check-out?', a: (s.cin ? 'Check-in is from ' + fmtTime(s.cin) : 'Check-in is in the afternoon') + (s.cout ? ' and check-out is until ' + fmtTime(s.cout) + '.' : '.') },
  { q: 'How do I pay?', a: 'Sending a reservation is free. You pay at the front desk, in cash or by GCash, once your reservation is approved.' },
  { q: 'How do I know if my reservation is approved?', a: 'Open Check status and enter your reference number (for example TI-123456). It shows Pending, Approved or Declined.' },
];

export default function Home({ pub, go }) {
  const s = pub.settings || {};
  const name = s.name || 'Tuluyan Inn';
  const online = s.online !== false;
  const a = (pub.showcase && pub.showcase.about) || {};
  const points = a.points && a.points.length ? a.points : DEFAULT_POINTS;
  const sc = pub.showcase || {};
  const fac = sc.facilities || [];
  const faq = sc.faq && sc.faq.length ? sc.faq : defaultFaq(s);
  const story = (a.text || name + ' is a simple, comfortable place to stay, for a night or for a month. '
    + 'Choose a unit in a shared room or a private room, reserve online, and we will have it ready when you arrive.')
    .split(/\n\s*\n|\n/).map(p => p.trim()).filter(Boolean);
  const map = a.address && 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a.address);

  const rooms = pub.rooms;
  const total = rooms.reduce((t, r) => t + Number(r.beds || 0), 0);
  const free = rooms.filter(r => r.bookable).reduce((t, r) => t + Number(r.free || 0), 0);
  const [hover, setHover] = useState(null);
  const [pin, setPin] = useState(null);
  const open = hover || pin;
  const close = () => { setHover(null); setPin(null); };
  const inn = useRef(null);

  // Tap outside the building or press Escape to close a room's card.
  useEffect(() => {
    if (!open) return undefined;
    const out = e => { if (inn.current && !inn.current.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);

  return html`<div className="home">
    <${Showcase} pub=${pub} go=${go}/>

    <section className="scene" aria-labelledby="inn-h">
      <div className="sky" aria-hidden="true"><span className="moon"/></div>
      <div className="scene-in pin">
        <div className="inn-wrap">
          <div className="inn-head">
            <span className="kick">Tonight at ${name}</span>
            <h2 id="inn-h">${online ? html`<span className="glow">${free}</span> of ${total} units are free tonight` : 'Online reservations are closed'}</h2>
            <p>Every window is a unit. A lit window is free. Point at a room (or tap it) to see the price.</p>
          </div>
          <div className="inn" ref=${inn}>
            <div className="roof" aria-hidden="true"><span>${name}</span></div>
            <div className="facade">
              ${rooms.length
                ? html`<div className="units">${rooms.map(r => html`<${Unit} key=${r.id} r=${r} open=${open === r.id} pinned=${pin === r.id} setHover=${setHover} setPin=${setPin} online=${online} go=${go}/>`)}</div>`
                : html`<p className="inn-empty">Our rooms will be listed here soon.</p>`}
              <div className="ground">
                <span className="lamp" aria-hidden="true"/>
                <button type="button" className="door" onClick=${() => go(online ? 'reserve' : 'contact')}>
                  <span>${online ? 'Come in' : 'Message us'}</span><small>${online ? 'Reserve a unit' : 'Reservations closed'}</small>
                </button>
                <span className="lamp" aria-hidden="true"/>
              </div>
            </div>
          </div>
          <ul className="legend" aria-label="What the windows mean">
            <li><i className="lit"/> Free tonight</li>
            <li><i/> Taken</li>
            <li><i className="wsh"/> Under maintenance</li>
          </ul>
        </div>

        <aside className="sign" aria-labelledby="about-h">
          <div className="sign-ropes" aria-hidden="true"><i/><i/></div>
          <div className="sign-board">
            <span className="kick">About us</span>
            <h2 id="about-h">${a.title || 'Your home in the city'}</h2>
            ${story.map((p, k) => html`<p key=${k}>${p}</p>`)}
            <ul className="sign-pts">
              ${points.map((p, k) => html`<li key=${k}>
                <span className="ap-ic"><${Ic} n=${ICONS[k % ICONS.length]} s=${18}/></span>
                <div><b>${p.t}</b>${p.d && html`<span>${p.d}</span>`}</div>
              </li>`)}
            </ul>
            <a className="btn ghost sm" href="#/rooms"><${Ic} n="bed" s=${15}/> All rooms & rates</a>
          </div>
        </aside>
      </div>

      <div className="street" aria-label="Visit us">
        <ul className="pin">
          ${a.address && html`<li><${Ic} n="home" s=${17}/><a href=${map} target="_blank" rel="noopener">${a.address}</a></li>`}
          ${s.phone && html`<li><${Ic} n="phone" s=${17}/><a href=${telHref(s.phone)}>${s.phone}</a></li>`}
          ${s.email && html`<li><${Ic} n="mail" s=${17}/><a href=${'mailto:' + s.email}>${s.email}</a></li>`}
          ${(s.cin || s.cout) && html`<li><${Ic} n="clock" s=${17}/><span>
            ${s.cin ? 'Check-in ' + fmtTime(s.cin) : ''}${s.cin && s.cout ? ' · ' : ''}${s.cout ? 'check-out ' + fmtTime(s.cout) : ''}
          </span></li>`}
        </ul>
      </div>
    </section>

    <section className="know" aria-labelledby="know-h">
      <div className="know-in pin">
        <h2 id="know-h" className="sr">Good to know</h2>
        ${fac.length > 0 && html`<div className="know-fac">
          <span className="kick">Around the inn</span>
          <h3>Shared facilities</h3>
          <ul>${FACILITIES.filter(([k]) => fac.includes(k)).map(([k, l, ic]) => html`<li key=${k}><span className="ap-ic"><${Ic} n=${ic} s=${18}/></span>${l}</li>`)}</ul>
        </div>`}
        <div className="know-faq">
          <span className="kick">Questions</span>
          <h3>Good to know before you come</h3>
          ${faq.map((x, k) => html`<details key=${k} className="faq"><summary>${x.q}</summary><p>${x.a}</p></details>`)}
          <p className="hint">Something else? <a href="#/contact">Send us a message</a>.</p>
        </div>
      </div>
    </section>
  </div>`;
}
