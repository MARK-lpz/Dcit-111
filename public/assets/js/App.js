// Staff portal shell: sign-in, session, auto-refresh, notifications, routing and the sidebar built from the role menus.
// The guest website is a separate entry (guest.js); signed-out staff always see the staff sign-in here.
import { html, useState, useEffect, useRef } from './lib/react.js';
import { setCur, today } from './lib/format.js';
import { api, getToken, setToken, setAuthHandler } from './lib/api.js';
import { Ic, Guard, Bell, UserMenu, Splash } from './components/index.js';
import Login from './pages/auth/Login.js';
import Account from './pages/shared/Account.js';
import Settings from './pages/shared/Settings.js';
import adminMenu from './pages/admin/menu.js';
import employeeMenu from './pages/employee/menu.js';

// Each role's sidebar lives in pages/<role>/menu.js as {id, label, icon, page}.
const MENUS = { admin: adminMenu, employee: employeeMenu };

// [page id, label, icon] per staff role. Guests have no account: they use the separate guest site.
const NAV = Object.fromEntries(Object.entries(MENUS).map(([role, m]) => [role, m.map(n => [n.id, n.label, n.icon])]));

// Page id -> component for every menu item, plus Profile and Settings (both roles, opened from the ⋮ menu).
const PG = { account: Account, settings: Settings };

// Reload while signed in: the logo screen stays at least this long, then fades out (same timing as Break and Chill).
const SPLASH_MS = 1100;
const SPLASH_FADE_MS = 450;
Object.values(MENUS).forEach(m => m.forEach(n => { PG[n.id] = n.page; }));

// Collections that pages may still change through upd() (diffed and sent as POST/PUT/DELETE).
const SYNCED = ['rooms', 'tenants', 'maint', 'ann', 'inq', 'settings'];

// Real-time updates: every SYNC_MS the screen asks the server for its change number (a tiny reply) and downloads
// the data only when it changed. A full download still happens every FULL_MS for time-based alerts (overdue, a new day).
const SYNC_MS = 3000;
const FULL_MS = 60000;
const IDLE_MS = 20 * 60 * 1000;

const homeOf = () => 'dashboard';
const allowed = (role, p) => p === 'account' || p === 'settings' || (NAV[role] || []).some(n => n[0] === p);
// Name and icon of the pages that are not in the sidebar.
const EXTRA = { account: ['Profile', 'user'], settings: ['Settings', 'set'] };

const roleLabel = r => (r === 'admin' ? 'Administrator' : 'Employee');

// Small numbers on nav items for things that are waiting.
function navCounts(db, role) {
  const t = today();
  const open = db.maint.filter(m => m.status !== 'Resolved').length;
  if (role === 'admin') {
    return {
      allocation: db.res.filter(r => r.status === 'Pending').length,
      maint: open,
      billing: db.bills.filter(b => b.status === 'Unpaid').length,
      inq: db.inq.filter(q => !q.ans_by && !q.spam).length,
    };
  }
  return {
    allocation: db.allocs.filter(a => a.status === 'Reserved' && a.in <= t).length,
    maint: open,
    billing: db.bills.filter(b => b.status === 'Unpaid').length,
    inq: db.inq.filter(q => !q.ans_by && !q.spam).length,
  };
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export default function App() {
  const [me, setMe] = useState(null);
  const [ready, setReady] = useState(false);
  const [db, setDb] = useState(null);
  const [page, setPage] = useState('dashboard');
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [note, setNote] = useState('');
  const [sel, setSel] = useState('');
  // Thin loading bar at the top of the window (like YouTube's) while the logo click reloads the data: '' | 'run' | 'done'.
  const [bar, setBar] = useState('');
  const barTimer = useRef(null);
  const barTok = useRef(0);         // the latest page click (an older one finishing must not end the bar)
  // 'shown' → 'leaving' (fading) → null. Only when the page opens with a saved sign-in, never on the sign-in page.
  const [splash, setSplash] = useState(() => (getToken() ? 'shown' : null));
  const splashFrom = useRef(Date.now());

  const ref = useRef(null);        // latest data (also holds optimistic changes from upd)
  const syncing = useRef(0);       // number of upd() syncs in flight
  const loading = useRef(false);   // an auto-refresh request is in flight
  const rev = useRef(null);        // the server's change number the shown data was read at
  const fullAt = useRef(0);        // when the data was last downloaded
  const asking = useRef(false);    // a /sync request is in flight
  const gen = useRef(0);           // bumps on every refresh/upd so stale responses are ignored
  const lastNote = useRef(null);   // newest notification id already seen
  const toastTimer = useRef(null);
  const meAt = useRef(0);          // when the profile was last changed on this screen

  const show = (msg, icon) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, icon });
    toastTimer.current = setTimeout(() => setToast(null), icon ? 5000 : 2800);
  };
  const say = m => { if (m) show(String(m)); };

  // Every log out returns to the staff sign-in; an automatic one (n is a string) shows why.
  const logout = n => {
    const auto = typeof n === 'string';
    setToken(null);
    setMe(null);
    setDb(null);
    ref.current = null;
    lastNote.current = null;
    setNote(auto ? n : '');
  };

  // Loads everything the signed-in role may see. auto=true for the background refresh.
  const refresh = async (auto = false) => {
    const g = ++gen.current;
    const started = Date.now();
    if (auto) loading.current = true;
    try {
      const d = await api('GET', '/data');
      if (g !== gen.current || !getToken()) return;
      if (auto && syncing.current > 0) return;
      setCur(d.settings && d.settings.cur);

      // Toast the newest unread notification that arrived since the last refresh.
      const notes = d.notes || [];
      const newest = notes.length ? Math.max(...notes.map(n => Number(n.id))) : 0;
      if (lastNote.current !== null) {
        const fresh = notes.filter(n => !n.read && Number(n.id) > lastNote.current);
        if (fresh.length) show(fresh[0].msg + (fresh.length > 1 ? ' (+' + (fresh.length - 1) + ' more)' : ''), 'bell');
      }
      lastNote.current = Math.max(lastNote.current || 0, newest);

      ref.current = d;
      rev.current = d.rev ?? null;
      fullAt.current = Date.now();
      setDb(d);
      // A /data response that started before a local profile change (e.g. the theme toggle) must not undo it.
      if (d.me && started > meAt.current) setMe(u => (u && JSON.stringify(u) !== JSON.stringify({ ...u, ...d.me }) ? { ...u, ...d.me } : u));
    } catch (e) {
      if (!auto) say(e.message);
    } finally {
      if (auto) loading.current = false;
    }
  };

  // Sign in from a saved token.
  useEffect(() => {
    setAuthHandler(() => logout('Your session expired. Please sign in again.'));
    if (!getToken()) return setReady(true);
    api('GET', '/auth/me')
      .then(u => { setMe(u); setPage(homeOf(u.role)); })
      .catch(() => setToken(null))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => { if (me) refresh(); }, [me && me.id]);

  // Real-time: while the tab is visible, ask every 3 s whether anything changed and reload only then
  // (and at least once a minute). A hidden tab does not ask; it catches up as soon as it is shown again.
  useEffect(() => {
    if (!me) return;
    const tick = async () => {
      if (document.visibilityState !== 'visible' || syncing.current > 0 || loading.current || asking.current) return;
      if (Date.now() - fullAt.current >= FULL_MS) return refresh(true);
      asking.current = true;
      try {
        const r = await api('GET', '/sync');
        if (r && r.rev !== rev.current && syncing.current === 0 && !loading.current) refresh(true);
      } catch {
        // offline for a moment: try again on the next tick
      } finally {
        asking.current = false;
      }
    };
    const iv = setInterval(tick, SYNC_MS);
    const vis = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', vis); };
  }, [me && me.id]);

  // Sign out after 20 minutes without clicks or key presses (auto-refresh does not count).
  useEffect(() => {
    if (!me) return;
    let t;
    const reset = () => {
      clearTimeout(t);
      t = setTimeout(() => logout('You were signed out after 20 minutes of inactivity.'), IDLE_MS);
    };
    reset();
    const ev = ['click', 'keydown', 'touchstart'];
    ev.forEach(e => addEventListener(e, reset));
    return () => { clearTimeout(t); ev.forEach(e => removeEventListener(e, reset)); };
  }, [me && me.id]);

  // Theme: data-theme on <html>; none means "follow the device".
  const theme = (me && me.theme) || 'system';
  useEffect(() => {
    const el = document.documentElement;
    if (theme === 'light' || theme === 'dark') el.dataset.theme = theme;
    else delete el.dataset.theme;
  }, [theme]);

  // Compact view and text size (Settings → Appearance): data attributes on <html>, styled in css/layout.css.
  const density = (me && me.density) || 'default';
  const textsize = (me && me.textsize) || 'normal';
  useEffect(() => {
    const el = document.documentElement;
    if (density === 'compact') el.dataset.density = 'compact';
    else delete el.dataset.density;
    if (textsize === 'large' || textsize === 'xl') el.dataset.text = textsize;
    else delete el.dataset.text;
  }, [density, textsize]);

  // Close the mobile menu with Escape.
  useEffect(() => {
    if (!open) return;
    const k = e => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);

  useEffect(() => { window.scrollTo(0, 0); }, [page]);

  // upd(collection, fn): optimistic local change, then the diff is sent to the server (which checks permissions).
  const sync = async (k, prev, next) => {
    syncing.current++;
    try {
      if (k === 'settings') {
        await api('PUT', '/settings', next);
      } else {
        const before = new Map(prev.map(r => [r.id, r]));
        const keep = new Set(next.map(r => r.id));
        for (const r of next) {
          const o = before.get(r.id);
          if (!o) await api('POST', '/' + k, r);
          else if (JSON.stringify(o) !== JSON.stringify(r)) await api('PUT', '/' + k + '/' + r.id, r);
        }
        for (const o of prev) if (!keep.has(o.id)) await api('DELETE', '/' + k + '/' + o.id);
      }
    } catch (e) {
      say(e.message);
    }
    syncing.current--;
    await refresh();
  };
  const upd = (k, fn) => {
    if (!SYNCED.includes(k)) {
      console.warn('upd("' + k + '") is not supported; use act() with the action endpoint.');
      return;
    }
    const prev = ref.current[k];
    const next = fn(prev);
    gen.current++;
    ref.current = { ...ref.current, [k]: next };
    setDb(ref.current);
    sync(k, prev, next);
  };

  // Hold the logo for SPLASH_MS from page load (or until the data is in, if that takes longer), then fade it out.
  const splashReady = ready && (!me || !!db);
  useEffect(() => {
    if (!splash || !splashReady) return;
    const wait = splash === 'shown' ? Math.max(0, SPLASH_MS - (Date.now() - splashFrom.current)) : SPLASH_FADE_MS;
    const t = setTimeout(() => setSplash(splash === 'shown' ? 'leaving' : null), wait);
    return () => clearTimeout(t);
  }, [splash, splashReady]);

  const onLogin = r => {
    // The staff portal does not use the hash; drop any leftover one (e.g. an old "#/staff" link).
    if (location.hash) { try { history.replaceState(null, '', location.pathname + location.search); } catch {} }
    setToken(r.token);
    setNote('');
    setMe(r.user);
    setPage(homeOf(r.user.role));
  };

  const busy = !ready || (me && !db);
  const sp = splash && html`<${Splash} leaving=${splash === 'leaving'}/>`;
  if (busy) return sp || html`<div className="login"><p role="status">Loading…</p></div>`;
  if (!me) return html`<${Login} onLogin=${onLogin} note=${note}/>${sp}`;

  const role = me.role;
  const nav = NAV[role] || [];
  const cur = allowed(role, page) ? page : homeOf(role);
  const P = PG[cur];
  const go = p => { setPage(allowed(role, p) ? p : homeOf(role)); setOpen(false); };
  const setMeLocal = u => { meAt.current = Date.now(); setMe(u); };
  const c = { db, upd, log: () => {}, say, role, user: me, setMe: setMeLocal, refresh: () => refresh(), go, sel, setSel };
  const counts = navCounts(db, role);
  const notes = db.notes || [];
  const unread = Number(db.unread || 0);

  const markRead = async ids => {
    // Show it as read immediately, then confirm with the server.
    const set = ids && new Set(ids);
    const list = notes.map(n => (!set || set.has(n.id) ? { ...n, read: true } : n));
    ref.current = { ...ref.current, notes: list, unread: list.filter(n => !n.read).length };
    setDb(ref.current);
    try {
      await api('POST', '/notes/read', ids ? { ids } : {});
    } catch (e) {
      say(e.message);
    }
    refresh();
  };
  // Removes notifications (the ones in the open bell tab) for good.
  const clearNotes = async ids => {
    const set = new Set(ids);
    const list = notes.filter(n => !set.has(n.id));
    ref.current = { ...ref.current, notes: list, unread: list.filter(n => !n.read).length };
    setDb(ref.current);
    try {
      await api('POST', '/notes/clear', { ids });
    } catch (e) {
      say(e.message);
    }
    refresh();
  };
  const pickNote = n => {
    if (!n.read) markRead([n.id]);
    // page "maint#M12": open the page and that item's details.
    const [p, ref] = String(n.page || '').split('#');
    if (!p || !allowed(role, p)) return;
    if (ref && p === 'maint') setSel({ maint: ref, at: Date.now() });
    go(p);
  };

  // Top bar: the current page's name and icon (Profile and Settings come from the ⋮ menu, not the sidebar).
  const here = ((NAV[role] || []).find(n => n[0] === cur) || [cur, ...(EXTRA[cur] || ['', 'home'])]).slice(1);

  // Like YouTube: the sidebar items and the logo open a page and load fresh data for it, with the thin bar running
  // across the top until the data is in (no full page reload). The logo opens the Dashboard.
  const openPage = async p => {
    const tok = ++barTok.current;
    clearTimeout(barTimer.current);
    setBar('');
    requestAnimationFrame(() => setBar('run'));   // restart the bar when clicking again while it runs
    go(p);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const started = Date.now();
    await refresh();
    await new Promise(r => setTimeout(r, Math.max(0, 400 - (Date.now() - started))));
    if (tok !== barTok.current) return;           // a newer click owns the bar now
    setBar('done');
    barTimer.current = setTimeout(() => { if (tok === barTok.current) setBar(''); }, 450);
  };
  const home = () => openPage('dashboard');

  return html`<div className="app">
    ${bar && html`<div className=${'topbar ' + bar} role="progressbar" aria-label="Loading"></div>`}
    ${open && html`<div className="sh" onClick=${() => setOpen(false)}/>`}
    <aside className=${'side' + (open ? ' open' : '')} aria-label="Main navigation">
      <button type="button" className="logo logo-btn" title="Tuluyan Inn Home" aria-label="Tuluyan Inn: go to the Dashboard and refresh"
        onClick=${home}>TULUYAN <b>INN</b><small>HOSTEL MANAGEMENT SYSTEM</small></button>
      <nav>${nav.map(n => html`<button key=${n[0]} className="nav" aria-current=${cur === n[0] ? 'page' : undefined} onClick=${() => openPage(n[0])}>
        <${Ic} n=${n[2]}/>
        <span className="nl-t">${n[1]}</span>
        ${counts[n[0]] > 0 && html`<span className="cnt">${counts[n[0]]}<span className="sr"> waiting</span></span>`}
      </button>`)}</nav>
      <p className="side-foot">Profile, Settings and Logout are in the ⋮ menu at the top right.</p>
    </aside>
    <div className="main">
      <header className="top">
        <button className="ibtn mob" aria-label="Open menu" aria-expanded=${open} onClick=${() => setOpen(true)}><${Ic} n="menu"/></button>
        <div className="tt">
          <span className="tt-i" aria-hidden="true"><${Ic} n=${here[1]}/></span>
          <span className="tt-x"><small>${role === 'admin' ? 'Admin panel' : 'Employee panel'}</small><strong>${here[0]}</strong></span>
        </div>
        <div className="row tr">
          <${Bell} notes=${notes} unread=${unread} onPick=${pickNote} onReadAll=${() => markRead(null)} onClear=${clearNotes}/>
          <${UserMenu} me=${me} roleLabel=${roleLabel(role)} cur=${cur} go=${go} onLogout=${() => logout()}/>
        </div>
      </header>
      <header className="print-only lh">
        <div className="lh-top">
          <div>
            <b className="lh-name">${(db.settings && db.settings.name) || 'Tuluyan Inn'}</b>
            <span className="lh-sub">${[db.settings && db.settings.phone, db.settings && db.settings.email].filter(Boolean).join(' · ')}</span>
          </div>
          <div className="lh-meta">Printed ${new Date().toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}<br/>by ${me.name} (${roleLabel(role)})</div>
        </div>
        <h1 className="lh-title">${here[0]}</h1>
      </header>
      <${Guard} key=${cur}><${P} ...${c}/><//>
      <footer className="print-only sign">
        <div><span className="sign-line">${me.name}</span><small>Prepared by · ${roleLabel(role)}</small></div>
        <div><span className="sign-line"></span><small>Checked / approved by</small></div>
        <div><span className="sign-line"></span><small>Date</small></div>
      </footer>
    </div>
    ${toast && html`<div className=${'toast' + (toast.icon ? ' tn' : '')} role="status">
      ${toast.icon && html`<${Ic} n=${toast.icon} s=${18}/>`}<span>${toast.msg}</span>
    </div>`}
    ${sp}
  </div>`;
}
