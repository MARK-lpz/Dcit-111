// Guest website shell (client side): header, tabs, footer and URL-hash routing (readHash, goHash).
// Public guest website: no account needed. Pages are picked from the URL hash
// (#/rooms, #/reserve, #/status, #/contact). Staff use the separate staff portal (/staff), not this site.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Ic } from '../../components/index.js';
import { setCur, fmtTime, telHref, money } from '../../lib/format.js';
import { api, siteUrl } from '../../lib/api.js';
import RoomListing from './RoomListing.js';
import Reserve from './Reserve.js';
import Status from './Status.js';
import Contact from './Contact.js';
import Home from './Home.js';

const TABS = [
  ['home', 'Home', 'home'],
  ['rooms', 'Rooms', 'bed'],
  ['reserve', 'Reserve', 'key'],
  ['status', 'Check status', 'search'],
  ['contact', 'Contact us', 'msg'],
];
const PAGES = { home: Home, rooms: RoomListing, reserve: Reserve, status: Status, contact: Contact };

const REFRESH_MS = 60000;

// "#/reserve?room=R1" → { page: 'reserve', q: { room: 'R1' } }. Unknown pages fall back to the home page.
export const readHash = () => {
  const h = (location.hash || '').replace(/^#\/?/, '');
  const [path, query = ''] = h.split('?');
  const page = path.split('/')[0];
  let q = {};
  try { q = Object.fromEntries(new URLSearchParams(query)); } catch {}
  return { page: Object.keys(PAGES).includes(page) ? page : 'home', q };
};

// "#/staff" was the old staff sign-in on this page; it now lives on the staff portal.
export const isStaffHash = () => /^#\/?staff(?:[/?]|$)/.test(location.hash || '');

// Opens the staff portal: the page's data-staff address when the server gives one, else <site base>/staff.
export const goStaff = () => {
  const root = document.getElementById('root');
  location.replace((root && root.dataset.staff) || siteUrl('staff'));
};

// Changes the hash; Portal listens to hashchange, so the back and forward buttons work too.
export const goHash = (page, q) => {
  const s = q ? new URLSearchParams(q).toString() : '';
  location.hash = '#/' + page + (s ? '?' + s : '');
};

// Footer: a "beds free tonight" strip with the Reserve button (lit windows like the Home scene), then four columns
// (about + socials, pages, contact, your stay) and a last line with © and Back to top.
function Footer({ pub, name, page }) {
  const s = (pub && pub.settings) || {};
  const rooms = (pub && pub.rooms) || [];
  const about = (pub && pub.showcase && pub.showcase.about) || {};
  const online = s.online !== false;
  const free = rooms.filter(r => r.bookable).reduce((n, r) => n + Number(r.free || 0), 0);
  const beds = rooms.reduce((n, r) => n + Number(r.beds || 0), 0);
  const rates = rooms.map(r => Number(r.rate)).filter(x => x > 0);
  const from = rates.length ? Math.min(...rates) : 0;
  const map = about.address && 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(about.address);
  const blurb = about.text || 'Comfortable rooms, fair prices and an easy online reservation, no account needed.';
  const ext = { target: '_blank', rel: 'noopener' };
  const links = [['home', 'Home'], ['rooms', 'Rooms & rates'], ['reserve', 'Reserve a unit'], ['status', 'Check reservation status'], ['contact', 'Contact us']];
  const top = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  return html`<footer className="pfoot">
    ${pub && page !== 'reserve' && html`<div className="pf-cta">
      <div className="pin">
        <div className="pf-cta-tx">
          <span className="gal-wins pf-wins" aria-hidden="true">
            ${Array.from({ length: Math.min(beds, 12) }, (_, k) => html`<i key=${k} className=${k < Math.min(free, 12) ? 'lit' : ''}/>`)}
          </span>
          <div>
            <strong>${online ? (free > 0 ? html`<b className="pf-lit">${free}</b> ${free === 1 ? 'unit is' : 'units are'} free tonight` : 'We are full tonight') : 'Online reservations are closed right now'}</strong>
            <span>${online ? (free > 0 ? 'Reserve online in a minute. No account needed.' : 'Reserve for another date, or message us.') : 'Call or message us and we will help you book.'}</span>
          </div>
        </div>
        ${online
          ? html`<a className="btn pf-btn" href="#/reserve"><${Ic} n="key" s=${17}/> Reserve a unit</a>`
          : html`<a className="btn pf-btn" href="#/contact"><${Ic} n="msg" s=${17}/> Contact us</a>`}
      </div>
    </div>`}

    <div className="pin pf-cols">
      <section className="pf-brand" aria-label=${'About ' + name}>
        <strong className="pf-name">${name}</strong>
        <p>${blurb}</p>
        ${(s.fb || s.msgr || s.ig) && html`<div className="social" aria-label="Follow us">
          ${s.fb && html`<a href=${s.fb} ...${ext} aria-label="Facebook" title="Facebook"><${Ic} n="fb"/></a>`}
          ${s.msgr && html`<a href=${s.msgr} ...${ext} aria-label="Messenger" title="Message us on Messenger"><${Ic} n="msgr"/></a>`}
          ${s.ig && html`<a href=${s.ig} ...${ext} aria-label="Instagram" title="Instagram"><${Ic} n="ig"/></a>`}
        </div>`}
      </section>

      <nav className="pf-nav" aria-label="Footer">
        <h2>Explore</h2>
        <ul>${links.map(l => html`<li key=${l[0]}><a href=${'#/' + l[0]} aria-current=${page === l[0] ? 'page' : undefined}>${l[1]}</a></li>`)}</ul>
      </nav>

      <section aria-labelledby="pf-contact">
        <h2 id="pf-contact">Contact</h2>
        <ul className="pf-list">
          ${s.phone && html`<li><${Ic} n="phone" s=${16}/><a href=${telHref(s.phone)}>${s.phone}</a></li>`}
          ${s.email && html`<li><${Ic} n="mail" s=${16}/><a href=${'mailto:' + s.email}>${s.email}</a></li>`}
          ${s.msgr && html`<li><${Ic} n="msgr" s=${16}/><a href=${s.msgr} ...${ext}>Message us on Messenger</a></li>`}
          ${about.address && html`<li><${Ic} n="home" s=${16}/><a href=${map} ...${ext}>${about.address}</a></li>`}
        </ul>
      </section>

      <section aria-labelledby="pf-stay">
        <h2 id="pf-stay">Your stay</h2>
        <ul className="pf-list">
          ${s.cin && html`<li><${Ic} n="clock" s=${16}/><span>Check-in from <b>${fmtTime(s.cin)}</b></span></li>`}
          ${s.cout && html`<li><${Ic} n="clock" s=${16}/><span>Check-out until <b>${fmtTime(s.cout)}</b></span></li>`}
          ${from > 0 && html`<li><${Ic} n="bed" s=${16}/><span>Units from <b>${money(from)}</b> a night</span></li>`}
          <li><span className=${'pf-dot' + (online ? ' on' : '')} aria-hidden="true"></span><span>Online reservations <b>${online ? 'open' : 'closed'}</b></span></li>
        </ul>
      </section>
    </div>

    <div className="pf-base">
      <div className="pin">
        <span>© ${new Date().getFullYear()} ${name}. No account needed: reserve online and check your status with your reference number.</span>
        <button type="button" className="pf-top" onClick=${top}><${Ic} n="arrow" s=${15}/> Back to top</button>
      </div>
    </div>
  </footer>`;
}

export default function Portal() {
  const [route, setRoute] = useState(readHash);
  const [pub, setPub] = useState(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const loading = useRef(false);
  const toastTimer = useRef(null);

  const say = m => {
    if (!m) return;
    clearTimeout(toastTimer.current);
    setToast(String(m));
    toastTimer.current = setTimeout(() => setToast(''), 3500);
  };

  // GET /public: hotel profile, rooms with free beds, guest announcements.
  const load = async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const d = await api('GET', '/public');
      setCur(d.settings && d.settings.cur);
      setPub(d);
      setErr('');
    } catch (e) {
      setErr(e.message);
    } finally {
      loading.current = false;
    }
  };

  useEffect(() => {
    load();
    const tick = () => { if (document.visibilityState === 'visible') load(); };
    const iv = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(iv);
      document.removeEventListener('visibilitychange', tick);
      clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    const h = () => {
      if (isStaffHash()) goStaff();
      else setRoute(readHash());
    };
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, []);

  const s = (pub && pub.settings) || {};
  const name = s.name || 'Tuluyan Inn';
  const page = PAGES[route.page] ? route.page : 'home';
  const P = PAGES[page];

  useEffect(() => { window.scrollTo(0, 0); }, [page]);

  // On Home the header floats see-through over the slideshow and turns solid once the page is scrolled.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const f = () => setScrolled(window.scrollY > 24);
    f();
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  }, []);
  useEffect(() => {
    const label = (TABS.find(t => t[0] === page) || TABS[0])[1];
    document.title = label + ' – ' + name;
  }, [page, name]);

  let body;
  if (pub) {
    body = html`<${P} key=${page} pub=${pub} q=${route.q} go=${goHash} say=${say} reload=${load}/>`;
  } else if (err) {
    body = html`<main className="page"><div className="card" role="alert">
      <h2>We could not load the guest page</h2>
      <p className="note">${err}</p>
      <button className="btn" onClick=${load}>Try again</button>
    </div></main>`;
  } else {
    body = html`<main className="page"><p role="status" className="note">Loading…</p></main>`;
  }

  const cur = t => (page === t ? 'page' : undefined);
  return html`<div className=${'portal' + (page === 'home' ? ' at-home' : '') + (scrolled ? ' scrolled' : '')}>
    <header className="ptop">
      <div className="pin">
        <a className="pbrand" href="#/home">
          <span className="pname">${name}</span>
          <small>Rooms · Reservations</small>
        </a>
        <nav className="ptabs" aria-label="Guest pages">
          ${TABS.filter(t => t[0] !== 'reserve').map(t => html`<a key=${t[0]} href=${'#/' + t[0]} title=${t[1]} aria-current=${cur(t[0])}>
            <${Ic} n=${t[2]} s=${17}/><span>${t[1]}</span>
          </a>`)}
        </nav>
        <a className="btn pcta" href="#/reserve" aria-current=${cur('reserve')}><${Ic} n="key" s=${17}/> Reserve a unit</a>
      </div>
    </header>

    <nav className="pbar" aria-label="Guest pages">
      ${[['home', 'Home', 'home'], ['rooms', 'Rooms', 'bed'], ['reserve', 'Reserve', 'key'], ['status', 'Status', 'search'], ['contact', 'Contact', 'msg']]
        .map(t => html`<a key=${t[0]} href=${'#/' + t[0]} className=${t[0] === 'reserve' ? 'pbar-main' : undefined} aria-current=${cur(t[0])}>
          <span className="pbar-ic"><${Ic} n=${t[2]} s=${t[0] === 'reserve' ? 22 : 20}/></span><span>${t[1]}</span>
        </a>`)}
    </nav>

    <div className="pbody">${body}</div>

    <${Footer} pub=${pub} name=${name} page=${page}/>

    ${toast && html`<div className="toast" role="status">${toast}</div>`}
  </div>`;
}
