// Guest page: check a reservation by its reference number.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Badge, Ic, Page, Btn } from '../../components/index.js';
import { fmtD } from '../../lib/format.js';
import { api } from '../../lib/api.js';

/* ------------------------------------------------------------------ */
/* "Reservations made on this device" (localStorage, optional)         */
/* ------------------------------------------------------------------ */

const KEY = 'ti-my-res';
const MAX_SAVED = 20;

// [{ref, room, date, name, savedAt}], newest first. Empty when storage is blocked.
export const loadMine = () => {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(x) ? x.filter(r => r && /^TI-\d{6}$/.test(r.ref)) : [];
  } catch {
    return [];
  }
};

const store = list => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_SAVED)));
    return true;
  } catch {
    return false;
  }
};

// Returns false when the browser does not allow saving (private mode, blocked storage).
export const rememberRes = r => store([
  { ref: r.ref, room: r.room, date: r.date, name: r.name, savedAt: new Date().toISOString() },
  ...loadMine().filter(x => x.ref !== r.ref),
]);

const forget = ref => store(loadMine().filter(x => x.ref !== ref));

/* ------------------------------------------------------------------ */

// Accepts "ti-123456", "TI 123456", "TI123456" or just "123456".
export const normRef = s => {
  const x = String(s || '').replace(/\s+/g, '').toUpperCase();
  if (/^\d{6}$/.test(x)) return 'TI-' + x;
  if (/^TI\d{6}$/.test(x)) return 'TI-' + x.slice(2);
  return x;
};

const getStatus = ref => api('GET', '/public/res/' + encodeURIComponent(ref));

const POLL_MS = 20000;
const FINAL = ['Approved', 'Declined'];

export function Result({ r }) {
  return html`<div className="card res-out" aria-live="polite">
    <div className="row between">
      <span className="mono" style=${{ fontWeight: 700, fontSize: 18 }}>${r.ref}</span>
      <${Badge} t=${r.status}/>
    </div>
    <p style=${{ margin: '10px 0 12px' }}>${r.message}</p>
    <dl className="facts">
      <div><dt>Name</dt><dd>${r.name}</dd></div>
      <div><dt>Room</dt><dd>${r.room}</dd></div>
      <div><dt>Move-in</dt><dd>${fmtD(r.date)}</dd></div>
      ${r.out && html`<div><dt>Check-out</dt><dd>${fmtD(r.out)}</dd></div>`}
      ${r.beds > 1 && html`<div><dt>Units</dt><dd>${r.beds}</dd></div>`}
    </dl>
  </div>`;
}

export default function Status({ q, say }) {
  const [ref, setRef] = useState(q.ref || '');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(null);
  const [err, setErr] = useState('');
  const [mine, setMine] = useState(loadMine);
  const [live, setLive] = useState({});
  const liveRef = useRef({});

  const check = async raw => {
    const r = normRef(raw);
    setErr('');
    setFound(null);
    if (!/^TI-\d{6}$/.test(r)) {
      setErr('Enter the reference number, for example TI-123456.');
      return;
    }
    setRef(r);
    setBusy(true);
    try {
      setFound(await getStatus(r));
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  // Opened from the reservation confirmation (#/status?ref=TI-…): look it up right away.
  useEffect(() => { if (q.ref) check(q.ref); }, [q.ref]);

  // Live status of the reservations saved on this device: on open, then every 20 s while visible.
  // Approved and Declined are final, so only the others are fetched again.
  const refs = mine.map(m => m.ref).join(',');
  useEffect(() => {
    let stop = false;
    const pull = async first => {
      if (document.visibilityState !== 'visible') return;
      for (const m of loadMine()) {
        const known = liveRef.current[m.ref];
        if (!first && known && FINAL.includes(known.status)) continue;
        let next;
        try {
          next = await getStatus(m.ref);
        } catch (e) {
          next = { ...(known || {}), error: e.status === 404 ? 'No longer found. Contact us if you need help.' : e.message };
        }
        if (stop) return;
        liveRef.current = { ...liveRef.current, [m.ref]: next };
        setLive(liveRef.current);
      }
    };
    pull(true);
    const iv = setInterval(() => pull(false), POLL_MS);
    const vis = () => { if (document.visibilityState === 'visible') pull(false); };
    document.addEventListener('visibilitychange', vis);
    return () => {
      stop = true;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [refs]);

  const remove = m => {
    forget(m.ref);
    setMine(loadMine());
    say(m.ref + ' removed from this device');
  };

  return html`<${Page} title="Check reservation status"
    sub="Enter the reference number you got after reserving. The status changes to Approved or Declined once the front desk reviews it.">
    <div className="grid two" style=${{ alignItems: 'start' }}>
      <div>
        <form className="card" onSubmit=${e => { e.preventDefault(); check(ref); }}>
          <label>Reference number
            <input required placeholder="TI-123456" autoComplete="off" autoCapitalize="characters" spellCheck="false"
              className="mono" value=${ref} onChange=${e => setRef(e.target.value)}/>
          </label>
          <p className="err" role="alert">${err}</p>
          <button className="btn" disabled=${busy}><${Ic} n="search" s=${16}/> ${busy ? 'Checking…' : 'Check status'}</button>
        </form>
        ${found && html`<${Result} r=${found}/>`}
      </div>

      <section className="card" aria-labelledby="mine-h">
        <h2 id="mine-h">Reservations made on this device</h2>
        ${mine.length
          ? html`<ul className="mylist">${mine.map(m => {
              const l = live[m.ref];
              return html`<li key=${m.ref}>
                <div className="row between">
                  <span className="mono" style=${{ fontWeight: 700 }}>${m.ref}</span>
                  ${l && l.status ? html`<${Badge} t=${l.status}/>` : html`<span className="hint">Checking…</span>`}
                </div>
                <div className="hint">${[l && l.name ? l.name : m.name, (l && l.room) || m.room, 'move-in ' + fmtD((l && l.date) || m.date)].filter(Boolean).join(' · ')}</div>
                ${l && l.message && html`<p style=${{ margin: '6px 0 0', fontSize: 14 }}>${l.message}</p>`}
                ${l && l.error && html`<p className="hint bad-t" style=${{ margin: '4px 0 0' }}>${l.error}</p>`}
                <div className="row" style=${{ marginTop: 8 }}>
                  <${Btn} c="ghost" onClick=${() => remove(m)}>Remove from this device<//>
                </div>
              </li>`;
            })}</ul>`
          : html`<p className="note" style=${{ margin: 0 }}>No reservations saved on this device yet.
              Reservations you send from this phone or computer appear here, and their status updates by itself.</p>`}
      </section>
    </div>
  <//>`;
}
