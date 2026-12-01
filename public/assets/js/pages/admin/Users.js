// User Management (admin only): one card per staff account.
// Each card shows who it is, what the role may do, the account status in plain words and the last sign-in.
// Problem accounts (locked or disabled) show the fix as a button; everything else is in the ⋯ menu.
import { html, useState, useEffect } from '../../lib/react.js';
import { Badge, Ic, Page, Btn, useModal, usePage, Avatar, ask } from '../../components/index.js';
import { cap, pwOk, userOk, relTime, fmtDT, fmtD, parseT, ymd } from '../../lib/format.js';
import { act } from '../../lib/api.js';
import { limitsOf } from '../../lib/data.js';

const FIELDS = [
  { k: 'name', l: 'Full name' },
  { k: 'username', l: 'Username', auto: 'off', ph: 'e.g. juan.cruz', help: 'Used to sign in. Letters, numbers, . _ -' },
  { k: 'email', l: 'Email (can also be used to sign in)', t: 'email' },
  { k: 'phone', l: 'Phone (optional)', opt: 1 },
  { k: 'role', l: 'Role', t: 'select', o: [['admin', 'Admin: full access'], ['employee', 'Employee: front desk only']] },
];
const PW = {
  k: 'password', l: 'Password', t: 'password', auto: 'new-password',
  help: 'At least 8 characters with a letter and a number.',
};

// What each role may do, in one line.
const CAN = {
  admin: 'Full access: rooms, rates, money, reports and accounts',
  employee: 'Front desk: check-ins, payments, requests and guests',
  tenant: 'Old guest account: can no longer sign in',
};
const roleText = r => (r === 'tenant' ? 'Guest (legacy)' : cap(r));
const locked = u => u.active && u.lock > Date.now();
const state = u => (!u.active ? 'disabled' : locked(u) ? 'locked' : 'active');
const clock = ms => new Date(ms).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });

const FILTERS = [
  ['all', 'All', () => true],
  ['admin', 'Admins', u => u.role === 'admin'],
  ['employee', 'Employees', u => u.role === 'employee'],
  ['attn', 'Needs attention', u => u.role !== 'tenant' && state(u) !== 'active'],
  ['tenant', 'Old guest accounts', u => u.role === 'tenant'],
];

export default function Users(c) {
  const { db, user } = c;
  const [sm, node] = useModal();
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState('');

  // Close the ⋯ menu on any outside click or Escape.
  useEffect(() => {
    if (!menu) return undefined;
    const close = e => { if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.uc-menu, .uc-more')) setMenu(''); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);

  // Runs an action and closes the modal when it worked.
  const go = async (method, path, body, ok) => {
    if (await act(c, method, path, body, ok)) sm(null);
  };
  // Same rule as the server: 3–30 characters, starts with a letter or digit, stored lowercase.
  const cleanUser = v => {
    const u = String(v.username || '').trim().toLowerCase();
    if (userOk(u)) return u;
    c.say('Username needs 3–30 characters: lowercase letters, numbers, dot, underscore or hyphen, starting with a letter or number');
    return null;
  };
  const checkPw = p => {
    if (pwOk(p || '')) return true;
    c.say('Password needs 8+ characters with a letter and a number');
    return false;
  };

  const add = () => sm({
    title: 'Add staff account',
    note: 'Only staff have accounts. Guests reserve on the public guest page without one. Give the new person their username and password; they can change the password under Profile.',
    wide: 'md',
    fields: [...FIELDS, PW],
    init: { role: 'employee' },
    cta: 'Create account',
    onSave: v => {
      const username = cleanUser(v);
      return username && checkPw(v.password) && go('POST', '/users', { ...v, username, phone: String(v.phone || '').trim() }, 'Account created for ' + v.name + ' (@' + username + ')');
    },
  });
  const edit = u => sm({
    title: 'Edit ' + u.name,
    note: u.id === user.id ? 'This is your own account. You cannot change your own role here.' : 'Changing the role changes what this person can open the next time the page refreshes.',
    wide: 'md',
    fields: u.id === user.id ? FIELDS.filter(f => f.k !== 'role') : FIELDS,
    init: u,
    onSave: v => {
      const username = cleanUser(v);
      return username && go('PUT', '/users/' + u.id, { name: v.name, username, email: v.email, phone: String(v.phone || '').trim(), role: u.id === user.id ? u.role : v.role }, 'Saved');
    },
  });
  const reset = u => sm({
    title: 'Reset password for ' + u.name,
    note: 'Type a new password and tell it to ' + u.name + '. They get a notice in their bell, and this also unlocks the account.',
    fields: [{ ...PW, l: 'New password' }],
    cta: 'Reset password',
    onSave: v => checkPw(v.password) && go('POST', '/users/' + u.id + '/reset', { password: v.password }, 'Password reset · ' + u.name + ' notified'),
  });
  const unlock = u => ask(sm, { title: 'Unlock ' + u.name + '?', note: u.name + ' can sign in again straight away with their current password. They get a notice in their bell.', cta: 'Unlock' },
    () => act(c, 'POST', '/users/' + u.id + '/unlock', {}, u.name + ' can sign in again'));
  const toggle = u => (u.active
    ? sm({
      title: 'Disable ' + u.name + '?',
      note: u.name + ' will not be able to sign in until you enable the account again. Nothing is deleted.',
      cta: 'Disable', danger: true,
      onSave: () => go('PUT', '/users/' + u.id, { active: false }, 'Account disabled'),
    })
    : ask(sm, { title: 'Enable ' + u.name + '?', note: u.name + ' will be able to sign in again.', cta: 'Enable' },
      () => act(c, 'PUT', '/users/' + u.id, { active: true }, u.name + ' can sign in again')));
  const remove = u => sm({
    title: 'Delete ' + u.name + '?',
    note: u.role === 'tenant'
      ? 'This old guest account cannot sign in any more. Their reservations and activity log entries are kept.'
      : 'The account is removed for good. Their activity log entries are kept. To only stop them signing in, choose Disable instead.',
    cta: 'Delete',
    onSave: () => go('DELETE', '/users/' + u.id, undefined, 'Account deleted'),
  });

  const needle = q.trim().toLowerCase();
  const counts = Object.fromEntries(FILTERS.map(([k, , f]) => [k, db.users.filter(f).length]));
  const filters = FILTERS.filter(([k]) => k === 'all' || counts[k] > 0 || tab === k);
  const rows = db.users
    .filter(FILTERS.find(f => f[0] === tab)[2])
    .filter(u => !needle || [u.name, u.username, u.email, u.phone].some(x => String(x || '').toLowerCase().includes(needle)))
    // Problems first, then admins, then by name; you are always first.
    .sort((a, b) => (b.id === user.id) - (a.id === user.id) || (state(a) === 'active') - (state(b) === 'active')
      || (a.role !== 'admin') - (b.role !== 'admin') || a.name.localeCompare(b.name));
  const pg = usePage(rows.length, { sizes: [12, 24, 48], reset: tab + '|' + q, label: 'items' });

  const lastIn = u => (u.last ? 'Last signed in ' + relTime(u.last) : 'Never signed in');

  const Card = (u, i) => {
    const me = u.id === user.id;
    const st = state(u);
    const legacy = u.role === 'tenant';
    const items = legacy ? [['Delete account', () => remove(u), 'bad']] : [
      ['Edit details', () => edit(u)],
      ['Reset password', () => reset(u)],
      ...(me ? [] : [[u.active ? 'Disable sign-in' : 'Enable sign-in', () => toggle(u)], ['Delete account', () => remove(u), 'bad']]),
    ];
    return html`<article key=${u.id} className=${'card uc ' + st + (legacy ? ' legacy' : '') + (pg.node && !pg.on(i) ? ' pg-off' : '')} aria-label=${u.name}>
      <header className="uc-top">
        <${Avatar} user=${u} className="uc-av"/>
        <div className="uc-id">
          <strong>${u.name}${me && html` <span className="uc-you">You</span>`}</strong>
          <span className="hint">${u.username ? '@' + u.username : 'no username'}</span>
        </div>
        <button type="button" className="uc-more" aria-label=${'Actions for ' + u.name} aria-haspopup="menu" aria-expanded=${menu === u.id}
          onClick=${() => setMenu(menu === u.id ? '' : u.id)}><${Ic} n="more" s=${18}/></button>
        ${menu === u.id && html`<div className="uc-menu" role="menu">
          ${items.map(([l, fn, tone]) => html`<button type="button" role="menuitem" key=${l} className=${tone || ''} onClick=${() => { setMenu(''); fn(); }}>${l}</button>`)}
        </div>`}
      </header>
      <div className="uc-role"><${Badge} t=${roleText(u.role)}/><span>${CAN[u.role] || ''}</span></div>
      <ul className="uc-facts">
        <li><${Ic} n="mail" s=${14}/><span>${u.email}</span></li>
        <li><${Ic} n="phone" s=${14}/><span>${u.phone || 'No phone'}</span></li>
        <li title=${u.last ? fmtDT(u.last) : undefined}><${Ic} n="clock" s=${14}/><span>${lastIn(u)}</span></li>
      </ul>
      <div className=${'uc-state ' + st}>
        ${st === 'active' && html`<span><i aria-hidden="true"></i><b>Active</b> · ${legacy ? 'kept for its old records' : 'can sign in'}</span>`}
        ${st === 'locked' && html`<span><b>Locked</b> after ${limitsOf(db).lockTries} wrong passwords. Opens by itself at ${clock(u.lock)}, or unlock it now.</span>
          <${Btn} onClick=${() => unlock(u)}>Unlock now<//>`}
        ${st === 'disabled' && html`<span><b>Disabled</b> · cannot sign in until you enable it.</span>
          <${Btn} onClick=${() => toggle(u)}>Enable<//>`}
      </div>
      ${u.created && html`<p className="uc-since hint">Account since ${fmtD(ymd(parseT(u.created) || new Date()))}</p>`}
    </article>`;
  };

  return html`<${Page} title="User Management">
    <div className="card uc-bar">
      <div className="lg-chips" role="group" aria-label="Show accounts">
        ${filters.map(([k, l]) => html`<button type="button" key=${k} className=${k === 'attn' ? 't-bad' : ''} aria-pressed=${tab === k} onClick=${() => setTab(k)}>
          ${l} <span>${counts[k]}</span></button>`)}
      </div>
      <label className="ib-search uc-q"><${Ic} n="search" s=${15}/>
        <input type="search" placeholder="Search name, username, email or phone" aria-label="Search users" value=${q} onInput=${e => setQ(e.target.value)}/>
      </label>
      <${Btn} onClick=${add}><${Ic} n="plus" s=${16}/> Add staff account<//>
      <p className="hint uc-help"><b>Admins</b> can do everything. <b>Employees</b> run the front desk: check-ins, check-outs and payments. Their walk-in bookings and extra charges come to you for approval.
        Accounts lock for ${limitsOf(db).lockMinutes} minutes after ${limitsOf(db).lockTries} wrong passwords (Settings › Limits & alerts).</p>
    </div>
    ${rows.length
      ? html`<div className="uc-grid">${rows.map(Card)}</div>${pg.node && html`<div className="card uc-pager">${pg.node}</div>`}`
      : html`<div className="card"><p className="hint" style=${{ margin: 0 }}>No accounts match.</p></div>`}
    ${node}
  <//>`;
}
