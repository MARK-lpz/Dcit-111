// Guest page: a room's gallery popup. Big photo with thumbnails (arrows, swipe or ← →) on the left; name,
// price, free beds, description, amenities, house rules and Reserve on the right. Esc, ✕ or a click outside closes it.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Ic, RoomImg } from '../../components/index.js';
import { money } from '../../lib/format.js';
import { mediaUrl } from '../../lib/media.js';
import { AMEN, roomPhotos, roomFacts, feeUnit } from '../../lib/amenities.js';
import { availability } from './RoomListing.js';

export default function RoomGallery({ r, idx = 0, online, go, onClose, fees = [], others = [], onOpen }) {
  const photos = roomPhotos(r).map(mediaUrl);
  const n = photos.length;
  const [i, setI] = useState(0);
  const [bad, setBad] = useState({});
  const box = useRef(null);
  const startX = useRef(null);
  const to = k => n && setI(((k % n) + n) % n);
  const a = availability(r);
  const can = online && r.bookable;
  const shut = r.status === 'Maintenance';
  const free = shut ? 0 : Math.max(0, Math.min(r.beds, Number(r.free || 0)));
  const amen = AMEN.filter(([k]) => (r.amen || []).includes(k));
  const rules = String(r.rules || '').split('\n').map(x => x.trim()).filter(Boolean);

  useEffect(() => {
    const prev = document.activeElement;
    if (box.current) box.current.focus();
    const k = e => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') setI(x => (n ? (x - 1 + n) % n : 0));
      if (e.key === 'ArrowRight') setI(x => (n ? (x + 1) % n : 0));
    };
    window.addEventListener('keydown', k);
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', k);
      document.body.style.overflow = scroll;
      if (prev && prev.focus && document.contains(prev)) prev.focus();
    };
  }, []);

  const pic = n > 0 && !bad[i];
  return html`<div className="ov gal-ov" onClick=${onClose}>
    <div ref=${box} className="gal" role="dialog" aria-modal="true" aria-labelledby="gal-h" tabIndex="-1" onClick=${e => e.stopPropagation()}>
      <div className="gal-media">
        <div className="gal-main"
          onPointerDown=${e => { startX.current = e.clientX; }}
          onPointerUp=${e => {
            const dx = startX.current === null ? 0 : e.clientX - startX.current;
            startX.current = null;
            if (Math.abs(dx) > 40) to(i + (dx < 0 ? 1 : -1));
          }}>
          ${pic
            ? html`<img className="gal-bg" src=${photos[i]} alt="" aria-hidden="true"/>
                <img key=${photos[i]} className="gal-img" src=${photos[i]} alt=${r.name + ', photo ' + (i + 1) + ' of ' + n}
                  onError=${() => setBad(b => ({ ...b, [i]: true }))}/>`
            : html`<div className="gal-none"><${RoomImg} i=${idx} priv=${r.beds < 3}/></div>`}
          ${n > 1 && html`
            <button type="button" className="gal-nav prev" aria-label="Previous photo" onClick=${() => to(i - 1)}>‹</button>
            <button type="button" className="gal-nav next" aria-label="Next photo" onClick=${() => to(i + 1)}>›</button>
            <span className="gal-count" aria-live="polite">${i + 1} / ${n}</span>`}
        </div>
        ${n > 1 && html`<div className="gal-thumbs" role="group" aria-label="Photos">
          ${photos.map((p, k) => html`<button key=${p} type="button" aria-label=${'Photo ' + (k + 1)} aria-current=${k === i ? 'true' : undefined} onClick=${() => to(k)}>
            <img src=${p} alt="" loading="lazy"/>
          </button>`)}
        </div>`}
      </div>

      <div className="gal-info">
        <button type="button" className="ibtn gal-x" aria-label="Close" onClick=${onClose}><${Ic} n="x"/></button>
        <span className=${'badge ' + a.tone}>${a.badge}</span>
        <h2 id="gal-h">${r.name}</h2>
        <div className="gal-price">${money(r.rate)} <small>/ night</small>
          ${+r.mrate > 0 && html`<span className="gal-m">or <b>${money(r.mrate)}</b> / month (30 nights)</span>`}</div>
        <div className="gal-beds" aria-label=${a.text}>
          <span className="gal-wins" aria-hidden="true">
            ${Array.from({ length: Math.min(r.beds, 12) }, (_, k) => html`<i key=${k} className=${shut ? 'wsh' : k < free ? 'lit' : ''}/>`)}
          </span>
          <span>${a.text}</span>
        </div>
        <ul className="facts-row">${roomFacts(r).map(([ic, t]) => html`<li key=${t}><${Ic} n=${ic} s=${15}/>${t}</li>`)}</ul>
        ${r.desc && html`<p className="gal-desc">${r.desc}</p>`}
        ${amen.length > 0 && html`<section>
          <h3>What's inside</h3>
          <ul className="gal-amen">${amen.map(([k, l, ic]) => html`<li key=${k}><${Ic} n=${ic} s=${18}/>${l}</li>`)}</ul>
        </section>`}
        ${rules.length > 0 && html`<section>
          <h3>House rules</h3>
          <ul className="gal-rules">${rules.map((x, k) => html`<li key=${k}>${x}</li>`)}</ul>
        </section>`}
        ${fees.length > 0 && html`<section>
          <h3>Extra fees</h3>
          <ul className="gal-fees">${fees.map((f, k) => html`<li key=${k}><span>${f.n}</span><b className="mono">${money(f.a)}<small>${feeUnit(f.u)}</small></b></li>`)}</ul>
        </section>`}
        ${others.length > 0 && onOpen && html`<section>
          <h3>Other rooms you may like</h3>
          <ul className="gal-more">${others.slice(0, 3).map(o => {
            const c = roomPhotos(o)[0];
            return html`<li key=${o.id}><button type="button" onClick=${() => onOpen(o.id)}>
              ${c ? html`<img src=${mediaUrl(c)} alt="" loading="lazy"/>` : html`<span className="gm-ph"><${Ic} n="bed" s=${18}/></span>`}
              <span><b>${o.name}</b><small>${money(o.rate)} / night · ${availability(o).badge}</small></span>
              <${Ic} n="arrow" s=${16}/>
            </button></li>`;
          })}</ul>
        </section>`}
        <div className="gal-cta">
          <button type="button" className="btn" disabled=${!can} onClick=${() => go('reserve', { room: r.id })}>
            ${!online ? 'Reservations closed' : r.bookable ? 'Reserve this room' : 'Not available'} ${can && html`<${Ic} n="arrow" s=${16}/>`}
          </button>
        </div>
      </div>
    </div>
  </div>`;
}
