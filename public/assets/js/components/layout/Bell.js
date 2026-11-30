// Notification bell in the staff top bar, with its dropdown list.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { relTime } from '../../lib/format.js';
import { Ic } from '../Icon.js';

// Icon shown next to a notification, by the page it points to.
const NOTE_IC = {
  allocation: 'key', rooms: 'bed', maint: 'tool', ann: 'mega', billing: 'card', tenants: 'user', logs: 'shield',
  dashboard: 'home', account: 'user', settings: 'set', users: 'users',
};

// The dropdown shows the newest PAGE notices; "Show more" adds PAGE more (the server sends up to 50).
const PAGE = 10;
const TABS = [['act', 'Needs action'], ['upd', 'Updates']];

/* ------------------------------------------------------------------ */
/* Notification bell                                                   */
/* ------------------------------------------------------------------ */

export function Bell({ notes, unread, onPick, onReadAll, onClear }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [tab, setTab] = useState('act');
  const [sure, setSure] = useState(false); // "Clear all" asks once more before removing
  useEffect(() => { if (!sure) return undefined; const t = setTimeout(() => setSure(false), 4000); return () => clearTimeout(t); }, [sure]);
  useEffect(() => setSure(false), [tab, open]); // a switched tab or a reopened panel asks again
  const wrap = useRef(null);
  const btn = useRef(null);

  const toggle = () => {
    // Open on "Needs action" unless only updates are unread.
    if (!open) setTab(notes.some(n => n.act && !n.read) || !notes.some(n => !n.act && !n.read) ? 'act' : 'upd');
    setOpen(!open);
  };

  useEffect(() => {
    if (!open) return setLimit(PAGE);   // start short again every time the bell is opened
    const outside = e => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    const esc = e => {
      if (e.key === 'Escape') {
        setOpen(false);
        if (btn.current) btn.current.focus();
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('touchstart', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('touchstart', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  // Two tabs: things the user has to do (the server flags them with act) and plain updates.
  const groups = { act: notes.filter(n => n.act), upd: notes.filter(n => !n.act) };
  const list = groups[tab];
  const pickTab = k => { setTab(k); setLimit(PAGE); };

  const label = 'Notifications' + (unread ? ', ' + unread + ' unread' : '');
  return html`<div className="bellw" ref=${wrap}>
    <button ref=${btn} type="button" className="ibtn" aria-label=${label} title="Notifications"
      aria-haspopup="true" aria-expanded=${open} aria-controls="note-panel" onClick=${toggle}>
      <${Ic} n="bell"/>
      ${unread > 0 && html`<span className="dot" aria-hidden="true">${unread > 99 ? '99+' : unread}</span>`}
    </button>
    ${open && html`<div className="np" id="note-panel" role="region" aria-label="Notifications">
      <div className="nph">
        <strong>Notifications</strong>
        <span className="row" style=${{ gap: 2 }}>
          ${unread > 0 && html`<button type="button" className="lnk" onClick=${onReadAll}>
            <${Ic} n="check" s=${15}/> Mark all as read
          </button>`}
          ${list.length > 0 && html`<button type="button" className="lnk" title=${'Remove every notification in ' + TABS.find(t => t[0] === tab)[1]}
            onClick=${() => { if (!sure) return setSure(true); setSure(false); onClear(list.map(n => n.id)); }}>${sure ? 'Tap again to clear ' + list.length : 'Clear all'}</button>`}
        </span>
      </div>
      <div className="ntabs" role="tablist" aria-label="Notification type">
        ${TABS.map(([k, l]) => {
          const n = groups[k].filter(x => !x.read).length;
          return html`<button key=${k} type="button" role="tab" aria-selected=${tab === k} onClick=${() => pickTab(k)}>
            ${l}${n > 0 && html`<span className="ntc">${n > 99 ? '99+' : n}<span className="sr"> unread</span></span>`}
          </button>`;
        })}
      </div>
      ${list.length
        ? html`<ul className="nl" role="tabpanel">${list.slice(0, limit).map(n => html`<li key=${n.id}>
            <button type="button" className=${'ni' + (n.read ? '' : ' unread')}
              onClick=${() => { setOpen(false); onPick(n); }}>
              <span className="nic"><${Ic} n=${NOTE_IC[String(n.page || '').split('#')[0]] || 'bell'} s=${16}/></span>
              <span className="nt">
                <span className="nm">${n.msg}</span>
                <span className="nw">${relTime(n.t)}${n.read ? '' : html`<span className="sr"> · unread</span>`}</span>
              </span>
              ${!n.read && html`<span className="ud" aria-hidden="true"/>`}
            </button>
          </li>`)}</ul>
          ${list.length > limit && html`<div className="npf">
            <span>Showing ${limit} of ${list.length}</span>
            <button type="button" className="lnk" onClick=${() => setLimit(limit + PAGE)}>Show more</button>
          </div>`}`
        : html`<p className="npe"><${Ic} n="check"/> ${tab === 'act' ? 'Nothing needs your action.' : 'No updates yet.'}</p>`}
    </div>`}
  </div>`;
}
