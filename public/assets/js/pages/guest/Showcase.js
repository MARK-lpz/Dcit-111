// Guest home page showcase: a full-width slideshow (the admin's slides, then rooms that have a photo) with an
// info bar attached underneath: beds free today, check-in, check-out and the lowest nightly rate.
// A photo smaller than the screen is not stretched (it would look blurry): it is shown sharp in a frame on the
// right, over a soft blurred copy of itself.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Ic } from '../../components/index.js';
import { money, fmtTime } from '../../lib/format.js';
import { mediaUrl } from '../../lib/media.js';
import { availability } from './RoomListing.js';

const EVERY_MS = 6000;
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Slides for the showcase; also used by the About section for its photos.
export const showSlides = pub => {
  const s = pub.settings || {};
  const sc = pub.showcase || { rooms: true, slides: [] };
  const name = s.name || 'Tuluyan Inn';
  const own = (sc.slides || []).map(x => ({ key: x.id, img: mediaUrl(x.img), kicker: name, title: x.title, text: x.text }));
  const rooms = sc.rooms === false ? [] : pub.rooms.filter(r => r.photo).map(r => ({
    key: 'r' + r.id, img: mediaUrl(r.photo), kicker: 'Our rooms', title: r.name,
    text: money(r.rate) + ' / night · ' + availability(r).text, room: r,
  }));
  return [...own, ...rooms];
};

export default function Showcase({ pub, go }) {
  const s = pub.settings || {};
  const name = s.name || 'Tuluyan Inn';
  const online = s.online !== false;

  let slides = showSlides(pub);
  if (!slides.length) {
    slides = [{ key: 'welcome', kicker: name, title: 'Welcome to ' + name, text: 'Comfortable rooms, fair prices and an easy online reservation, no account needed.' }];
  }

  const n = slides.length;
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [broken, setBroken] = useState({});
  const [small, setSmall] = useState({});
  const startX = useRef(null);
  const stage = useRef(null);
  const cur = Math.min(i, n - 1);
  const to = k => setI(((k % n) + n) % n);
  const auto = n > 1 && !paused && !still();

  useEffect(() => {
    if (!auto) return undefined;
    const t = setTimeout(() => setI(k => (k + 1) % n), EVERY_MS);
    return () => clearTimeout(t);
  }, [auto, cur, n]);

  // Smaller than 70% of the stage width → framed instead of stretched.
  const measure = (key, img) => {
    const w = stage.current ? stage.current.clientWidth : innerWidth;
    if (img.naturalWidth && img.naturalWidth < w * 0.7) setSmall(m => (m[key] ? m : { ...m, [key]: true }));
  };

  const bookable = pub.rooms.filter(r => r.bookable);
  const freeBeds = bookable.reduce((a, r) => a + Number(r.free || 0), 0);
  const rates = pub.rooms.map(r => Number(r.rate)).filter(x => x > 0);
  const from = rates.length ? Math.min(...rates) : 0;

  const reserve = x => go('reserve', x.room ? { room: x.room.id } : undefined);
  const canReserve = x => online && (!x.room || x.room.bookable);

  return html`<section className=${'show' + (auto ? ' playing' : '')} aria-roledescription="carousel" aria-label=${'About ' + name}
    onMouseEnter=${() => setPaused(true)} onMouseLeave=${() => setPaused(false)}
    onFocus=${() => setPaused(true)} onBlur=${() => setPaused(false)}
    onKeyDown=${e => { if (e.key === 'ArrowLeft') to(cur - 1); if (e.key === 'ArrowRight') to(cur + 1); }}
    onPointerDown=${e => { startX.current = e.clientX; }}
    onPointerUp=${e => {
      const dx = startX.current === null ? 0 : e.clientX - startX.current;
      startX.current = null;
      if (Math.abs(dx) > 50) to(cur + (dx < 0 ? 1 : -1));
    }}>
    <div className="show-stage" ref=${stage}>
      ${slides.map((x, k) => {
        const pic = x.img && !broken[x.key];
        const framed = pic && small[x.key];
        return html`<div key=${x.key} className=${'show-slide' + (k === cur ? ' on' : '') + (framed ? ' framed' : '') + (pic ? '' : ' plain')}
          role="group" aria-roledescription="slide" aria-label=${(k + 1) + ' of ' + n} aria-hidden=${k !== cur}>
          ${framed && html`<img className="show-bg" src=${x.img} alt=""/>`}
          ${pic && html`<img className="show-img" src=${x.img} alt="" loading=${k < 2 ? 'eager' : 'lazy'}
            onLoad=${e => measure(x.key, e.currentTarget)} onError=${() => setBroken(b => ({ ...b, [x.key]: true }))}/>`}
          <div className="show-shade"/>
          <div className="show-txt pin">
            <span className="show-kick">${x.kicker}</span>
            <h1>${x.title || 'Welcome to ' + name}</h1>
            ${x.text && html`<p>${x.text}</p>`}
            <div className="row">
              <button type="button" className="btn" tabIndex=${k === cur ? 0 : -1} disabled=${!canReserve(x)} onClick=${() => reserve(x)}>
                ${!online ? 'Reservations closed' : x.room && !x.room.bookable ? 'Not available' : x.room ? 'Reserve this room' : 'Reserve a unit'}
                <${Ic} n="arrow" s=${16}/>
              </button>
              <button type="button" className="btn ghost show-ghost" tabIndex=${k === cur ? 0 : -1} onClick=${() => go('rooms')}>
                <${Ic} n="bed" s=${16}/> See rooms & rates
              </button>
            </div>
          </div>
        </div>`;
      })}
      ${n > 1 && html`
        <button type="button" className="show-nav prev" aria-label="Previous slide" onClick=${() => to(cur - 1)}>‹</button>
        <button type="button" className="show-nav next" aria-label="Next slide" onClick=${() => to(cur + 1)}>›</button>
        <div className="show-dots" role="group" aria-label="Choose a slide">
          ${slides.map((x, k) => html`<button key=${x.key + (k === cur ? '-' + cur : '')} type="button" aria-label=${'Slide ' + (k + 1)}
            aria-current=${k === cur ? 'true' : undefined} onClick=${() => to(k)}><i/></button>`)}
        </div>`}
    </div>

    <ul className="show-bar" aria-label="At a glance">
      <li><${Ic} n="bed"/><span><b>${online ? freeBeds : '–'}</b> ${online ? (freeBeds === 1 ? 'unit free today' : 'units free today') : 'Online reservations closed'}</span></li>
      ${s.cin && html`<li><${Ic} n="clock"/><span><b>${fmtTime(s.cin)}</b> check-in</span></li>`}
      ${s.cout && html`<li><${Ic} n="clock"/><span><b>${fmtTime(s.cout)}</b> check-out</span></li>`}
      ${from > 0 && html`<li><${Ic} n="card"/><span>from <b>${money(from)}</b> / night</span></li>`}
    </ul>
  </section>`;
}
