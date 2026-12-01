// Announcements (both roles) as a bulletin board: the pinned (or newest) notice as a big card on top,
// the rest as compact cards. Audience chips and search filter; the admin posts, edits, pins and deletes (⋯ menu).
// Posts for Everyone or Guests also show on the public guest page; employees get a bell for every post.
import { html, useState, useEffect } from '../../lib/react.js';
import { TONE, Ic, Page, Btn, useModal, usePage, ask } from '../../components/index.js';
import { fmtD } from '../../lib/format.js';
import { act } from '../../lib/api.js';

const AUD = [
  ['All', 'Everyone (staff and the guest page)'],
  ['Staff', 'Staff only'],
  ['Tenants', 'Guests only (the guest page)'],
];
const onGuestPage = a => (a.aud || 'All') !== 'Staff';
const AUD_LABEL = { All: 'Everyone', Staff: 'Staff', Tenants: 'Guests' };

export default function Announcements(c) {
  const { db, role } = c;
  const adm = role === 'admin';
  const [sm, node] = useModal();
  const [aud, setAud] = useState('');
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState('');
  const [open, setOpen] = useState({}); // id → true when a compact card is expanded

  useEffect(() => {
    if (!menu) return undefined;
    const close = e => { if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.uc-menu, .uc-more')) setMenu(''); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);

  const fields = [
    { k: 'title', l: 'Title' },
    { k: 'aud', l: 'Audience', t: 'select', o: AUD, help: 'Employees always get a bell notification. Posts for everyone or guests also show on the public guest page.' },
    { k: 'body', l: 'Message', t: 'textarea', rows: 8 },
  ];
  const clean = v => ({ title: String(v.title || '').trim(), body: String(v.body || '').trim(), aud: v.aud || 'All' });
  const post = () => sm({
    title: 'New announcement', wide: 'md', fields, init: { aud: 'All' }, cta: 'Post',
    onSave: async v => {
      const body = clean(v);
      const r = await act(c, 'POST', '/ann', body, 'Announcement posted · employees notified' + (body.aud === 'Staff' ? '' : ' · shown on the guest page'));
      if (r) sm(null);
    },
  });
  const edit = a => sm({
    title: 'Edit announcement', wide: 'md', fields, init: { title: a.title, body: a.body, aud: a.aud || 'All' }, cta: 'Save',
    onSave: async v => { if (await act(c, 'PUT', '/ann/' + a.id, clean(v), 'Announcement updated · employees notified')) sm(null); },
  });
  const pin = a => {
    const on = a.pin !== 'yes';
    const was = on && db.ann.find(x => x.pin === 'yes' && x.id !== a.id);
    ask(sm, {
      title: (on ? 'Pin “' : 'Unpin “') + a.title + '”?',
      note: on
        ? 'It shows first on this board' + (onGuestPage(a) ? ' and on the guest page' : '') + '.' + (was ? ' “' + was.title + '” is unpinned.' : '')
        : 'It goes back to its place by date.',
      cta: on ? 'Pin to the top' : 'Unpin',
    }, () => act(c, 'PUT', '/ann/' + a.id, { pin: on ? 'yes' : '' },
      on ? 'Pinned to the top' + (onGuestPage(a) ? ' · also first on the guest page' : '') : 'Unpinned'));
  };
  const del = a => sm({
    title: 'Delete “' + a.title + '”?',
    note: 'It disappears for everyone who could see it' + (onGuestPage(a) ? ', including the guest page.' : '.'),
    cta: 'Delete',
    onSave: () => { sm(null); act(c, 'DELETE', '/ann/' + a.id, undefined, 'Announcement deleted'); },
  });

  // Pinned first, then newest.
  const all = [...db.ann].sort((a, b) => ((b.pin === 'yes') - (a.pin === 'yes')) || String(b.date).localeCompare(String(a.date)));
  const counts = { '': all.length, All: 0, Staff: 0, Tenants: 0 };
  all.forEach(a => { counts[a.aud || 'All']++; });
  const needle = q.trim().toLowerCase();
  const list = all.filter(a => (!aud || (a.aud || 'All') === aud) && (!needle || [a.title, a.body, a.by].join(' ').toLowerCase().includes(needle)));
  const [feat, ...rest] = list;
  const pg = usePage(rest.length, { sizes: [6, 12, 24], reset: aud + '|' + q, label: 'items' });

  const Menu = a => adm && html`<span className="al-more">
    <button type="button" className="uc-more mt-more" aria-label=${'Actions for ' + a.title} aria-haspopup="menu" aria-expanded=${menu === a.id}
      onClick=${() => setMenu(menu === a.id ? '' : a.id)}><${Ic} n="more" s=${16}/></button>
    ${menu === a.id && html`<div className="uc-menu al-menu" role="menu">
      <button type="button" role="menuitem" onClick=${() => { setMenu(''); edit(a); }}>Edit</button>
      <button type="button" role="menuitem" onClick=${() => { setMenu(''); pin(a); }}>${a.pin === 'yes' ? 'Unpin' : 'Pin to the top'}</button>
      <button type="button" role="menuitem" className="bad" onClick=${() => { setMenu(''); del(a); }}>Delete</button>
    </div>`}
  </span>`;
  const Meta = a => html`<div className="an-meta">
    ${a.pin === 'yes' && html`<span className="an-pin"><${Ic} n="pin" s=${13}/> Pinned</span>`}
    <span className=${'badge ' + (TONE[a.aud || 'All'] || 'mut')}>${AUD_LABEL[a.aud || 'All'] || a.aud}</span>
    ${onGuestPage(a) && html`<span className="hint">On the guest page</span>`}
    <span className="hint">${fmtD(a.date)}${a.by ? ' · ' + a.by : ''}</span>
  </div>`;

  return html`<${Page} title="Announcements">
    <div className="card uc-bar">
      <div className="lg-chips" role="group" aria-label="Audience">
        ${[['', 'All'], ['All', 'Everyone'], ['Staff', 'Staff'], ['Tenants', 'Guests']].map(([k, l]) => html`<button type="button" key=${k || 'any'}
          aria-pressed=${aud === k} onClick=${() => setAud(k)}>${l} <span>${counts[k]}</span></button>`)}
      </div>
      <label className="ib-search uc-q"><${Ic} n="search" s=${15}/>
        <input type="search" placeholder="Search notices" aria-label="Search announcements" value=${q} onInput=${e => setQ(e.target.value)}/></label>
      ${adm && html`<${Btn} onClick=${post}><${Ic} n="plus" s=${16}/> Post<//>`}
      <p className="hint uc-help">${adm
        ? 'Employees get a bell for every post. Posts for Everyone or Guests also show on the guest page; the pinned one shows first there too.'
        : 'Notices from the admin. New posts also appear in your bell.'}</p>
    </div>

    ${!feat
      ? html`<div className="card"><p className="hint" style=${{ margin: 0 }}>${needle || aud ? 'No announcement matches.' : 'No announcements yet.'}</p></div>`
      : html`<article className=${'card an-feat' + (feat.pin === 'yes' ? ' pinned' : '')} aria-label=${feat.title}>
          <header className="an-top"><h2>${feat.title}</h2>${Menu(feat)}</header>
          ${Meta(feat)}
          <p className="an-body">${feat.body}</p>
        </article>`}

    ${rest.length > 0 && html`<div className="an-grid">
      ${rest.map((a, i) => {
        const long = String(a.body || '').length > 160;
        return html`<article key=${a.id} className=${'card an-card' + (pg.node && !pg.on(i) ? ' pg-off' : '')} aria-label=${a.title}>
          <header className="an-top"><h3>${a.title}</h3>${Menu(a)}</header>
          ${Meta(a)}
          <p className=${'an-body' + (long && !open[a.id] ? ' clamp' : '')}>${a.body}</p>
          ${long && html`<button type="button" className="tn-link" aria-expanded=${!!open[a.id]} onClick=${() => setOpen(o => ({ ...o, [a.id]: !o[a.id] }))}>
            ${open[a.id] ? 'Show less' : 'Read more'}</button>`}
        </article>`;
      })}
    </div>`}
    ${pg.node && html`<div className="card uc-pager">${pg.node}</div>`}
    ${node}
  <//>`;
}
