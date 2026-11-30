// "⋮" menu in the staff top bar: Profile, Settings and Logout.
import { html, useState, useEffect, useRef } from '../../lib/react.js';
import { Ic } from '../Icon.js';
import { Avatar } from '../Avatar.js';

export function UserMenu({ me, roleLabel, cur, go, onLogout }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const btn = useRef(null);

  useEffect(() => {
    if (!open) return;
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

  const pick = f => () => { setOpen(false); f(); };
  const item = (id, label, icon) => html`<button type="button" role="menuitem" className="umi"
    aria-current=${cur === id ? 'page' : undefined} onClick=${pick(() => go(id))}>
    <${Ic} n=${icon} s=${18}/>${label}
  </button>`;

  return html`<div className="umw" ref=${wrap}>
    <${Avatar} user=${me} className="uav"/>
    <button ref=${btn} type="button" className="ibtn" aria-label="Account menu" title="Account menu"
      aria-haspopup="menu" aria-expanded=${open} aria-controls="user-menu" onClick=${() => setOpen(!open)}>
      <${Ic} n="more"/>
    </button>
    ${open && html`<div className="um" id="user-menu" role="menu" aria-label="Account menu">
      <div className="umh">
        <${Avatar} user=${me}/>
        <span><strong>${me.name}</strong>${roleLabel}${me.username ? ' · @' + me.username : ''}</span>
      </div>
      ${item('account', 'Profile', 'user')}
      ${item('settings', 'Settings', 'set')}
      <hr/>
      <button type="button" role="menuitem" className="umi out" onClick=${pick(() => onLogout())}>
        <${Ic} n="out" s=${18}/>Logout
      </button>
    </div>`}
  </div>`;
}
