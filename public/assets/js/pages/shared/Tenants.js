// Tenant Records (both roles): guest list on the left, the chosen guest's profile on the right.
// Filter chips: All, Staying now, Reserved, Owes money, Past guests. The profile shows the current stay,
// the balance (with Collect), and every stay and bill. On a phone: the list first, then the profile.
import { html, useState } from '../../lib/react.js';
import { Badge, Ic, Page, Tbl, Btn, useModal, usePage, initials } from '../../components/index.js';
import { money, fmtD, fmtDT, nights } from '../../lib/format.js';
import { roomName, activeStay, unitPlace } from '../../lib/data.js';
import { act } from '../../lib/api.js';

const FIELDS = [
  { k: 'name', l: 'Full name' },
  { k: 'phone', l: 'Phone' },
  { k: 'country', l: 'Country' },
  { k: 'email', l: 'Email', t: 'email', opt: 1 },
];

// Records belong to a tenant by id; older records without tid fall back to the name.
const mine = (t, x) => (x.tid ? x.tid === t.id : x.tenant === t.name);
// The day a guest actually left: the check-out time when recorded, else the planned date.
const leftOn = a => (a.cout_at ? String(a.cout_at).slice(0, 10) : a.out);

const FILTERS = [
  ['all', 'All', () => true],
  ['in', 'Staying now', g => g.stay && g.stay.status === 'Checked In'],
  ['res', 'Reserved', g => g.stay && g.stay.status === 'Reserved'],
  ['owe', 'Owes money', g => g.bal > 0],
  ['past', 'Past guests', g => !g.stay && g.past],
];

export default function Tenants(c) {
  const { db, role } = c;
  const adm = role === 'admin';
  const [sm, node] = useModal();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('all');
  const [selId, setSelId] = useState('');

  // Everything the list and profile need, per guest.
  const info = t => {
    const stays = db.allocs.filter(a => mine(t, a)).sort((a, b) => b.in.localeCompare(a.in));
    const bills = db.bills.filter(b => mine(t, b)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const live = stays.filter(activeStay);
    const stay = live.find(a => a.status === 'Checked In') || live.sort((a, b) => a.in.localeCompare(b.in))[0] || null;
    const done = stays.filter(a => a.status === 'Checked Out').sort((a, b) => leftOn(b).localeCompare(leftOn(a)));
    return {
      t, stays, bills, stay,
      past: done.length > 0,
      last: done[0] || null,
      bal: bills.filter(b => b.status === 'Unpaid').reduce((s, b) => s + Number(b.amt), 0),
      paid: bills.filter(b => b.status === 'Paid').reduce((s, b) => s + Number(b.amt), 0),
      visits: stays.filter(a => a.status !== 'Cancelled' && a.status !== 'No-show').length,
      nightsTotal: stays.filter(a => a.status !== 'Cancelled' && a.status !== 'No-show').reduce((s, a) => s + nights(a.in, a.out), 0),
    };
  };
  const all = db.tenants.map(info).sort((a, b) => a.t.name.localeCompare(b.t.name));
  const counts = Object.fromEntries(FILTERS.map(([k, , f]) => [k, all.filter(f).length]));
  const needle = q.trim().toLowerCase();
  const rows = all
    .filter(FILTERS.find(f => f[0] === tab)[2])
    .filter(g => !needle || [g.t.name, g.t.phone, g.t.email, g.t.country].join(' ').toLowerCase().includes(needle));
  const pg = usePage(rows.length, { reset: tab + '|' + q });
  const picked = rows.find(g => g.t.id === selId);
  const cur = picked || rows[pg.start] || null;

  const save = async (v, t) => {
    const body = {
      name: String(v.name || '').trim(),
      phone: String(v.phone || '').trim(),
      country: String(v.country || '').trim(),
      email: String(v.email || '').trim(),
    };
    const tail = adm ? '' : ' · admin notified';
    const r = t
      ? await act(c, 'PUT', '/tenants/' + t.id, body, body.name + ' updated' + tail)
      : await act(c, 'POST', '/tenants', body, body.name + ' added' + tail);
    if (r) {
      sm(null);
      if (!t && r.id) { setTab('all'); setQ(''); setSelId(r.id); }
    }
  };
  const add = () => sm({ title: 'Add tenant', note: 'A guest profile for the front desk. Stays and bills are added from Allocation.', wide: 'md', fields: FIELDS, cta: 'Add tenant', onSave: v => save(v) });
  const edit = t => sm({
    title: 'Edit ' + t.name,
    wide: 'md',
    fields: FIELDS,
    init: { name: t.name, phone: t.phone, country: t.country, email: t.email },
    note: 'A new name is copied to this tenant’s stays and bills.',
    onSave: v => save(v, t),
  });
  const del = t => sm({
    title: 'Delete ' + t.name + '?',
    note: 'The tenant profile is removed. Past stays and paid bills keep the name.',
    cta: 'Delete',
    onSave: () => {
      sm(null);
      setSelId('');
      act(c, 'DELETE', '/tenants/' + t.id, undefined, t.name + ' deleted');
    },
  });
  const collect = t => { c.setSel({ billing: t.name, billingTid: t.id }); c.go('billing'); };

  const stayText = a => unitPlace(db, a.room, a.bed);

  // ----- list item -----
  const Item = (g, i) => {
    const { t, stay, bal } = g;
    return html`<li key=${t.id} className=${pg.node && !pg.on(i) ? 'pg-off' : undefined}>
      <button type="button" className="ib-item tn-item" aria-current=${cur && cur.t.id === t.id ? 'true' : undefined} onClick=${() => setSelId(t.id)}>
        <span className="ib-av tn-av" aria-hidden="true">${initials(t.name)}</span>
        <span className="tn-main">
          <span className="ib-top"><strong>${t.name}</strong><span className="ib-age">${t.country && t.country !== '–' ? t.country : ''}</span></span>
          <span className="ib-tags">
            ${stay && stay.status === 'Checked In' && html`<span className="ib-tag ok"><${Ic} n="bed" s=${12}/>Staying · ${roomName(db, stay.room)} ${stay.bed}</span>`}
            ${stay && stay.status === 'Reserved' && html`<span className="ib-tag inf"><${Ic} n="cal" s=${12}/>Reserved · ${fmtD(stay.in)}</span>`}
            ${bal > 0 && html`<span className="ib-tag bad">Owes ${money(bal)}</span>`}
            ${!stay && !bal && html`<span className="ib-tag mut">${g.past ? 'Past guest' + (g.last ? ' · ' + fmtD(leftOn(g.last)) : '') : 'No stays yet'}</span>`}
          </span>
        </span>
      </button>
    </li>`;
  };

  // ----- profile -----
  const Profile = g => {
    const { t, stay, bal } = g;
    const blocked = stay ? 'This guest has an active stay' : bal > 0 ? 'This guest has an unpaid bill' : '';
    return html`<article className="ib-msg tn-prof" aria-label=${'Profile of ' + t.name}>
      <header className="ib-head">
        <button type="button" className="btn ghost sm ib-back" onClick=${() => setSelId('')}><${Ic} n="arrow" s=${14}/> All tenants</button>
        <div className="ib-who">
          <span className="ib-av tn-av lg" aria-hidden="true">${initials(t.name)}</span>
          <div><h2>${t.name}</h2>
            <div className="tn-contact">
              ${t.phone && html`<span><${Ic} n="phone" s=${13}/>${t.phone}</span>`}
              ${t.email && html`<span><${Ic} n="mail" s=${13}/>${t.email}</span>`}
              ${t.country && t.country !== '–' && html`<span><${Ic} n="home" s=${13}/>${t.country}</span>`}
              ${!t.phone && !t.email && html`<span>No phone or email</span>`}
            </div>
          </div>
        </div>
        <div className="row">
          <${Btn} c="ghost" onClick=${() => edit(t)}><${Ic} n="pen" s=${14}/> Edit<//>
          ${adm && html`<${Btn} c="ghost danger" disabled=${!!blocked} title=${blocked || undefined} onClick=${() => del(t)}>Delete<//>`}
        </div>
      </header>
      ${adm && blocked && html`<p className="hint tn-why">Delete is off: ${blocked.charAt(0).toLowerCase() + blocked.slice(1)}. Old records keep the name either way.</p>`}

      <div className="tn-facts">
        <section className=${'tn-fact' + (stay ? (stay.status === 'Checked In' ? ' ok' : ' inf') : '')}>
          <span className="tn-l">${stay ? (stay.status === 'Checked In' ? 'Staying now' : 'Reserved') : 'Current stay'}</span>
          ${stay
            ? html`<b>${stayText(stay)}</b><span className="hint">${fmtD(stay.in)} → ${fmtD(stay.out)} · ${nights(stay.in, stay.out)} night${nights(stay.in, stay.out) === 1 ? '' : 's'}</span>
              <button type="button" className="tn-link" onClick=${() => c.go('allocation')}>Open in Allocation</button>`
            : html`<b>Not staying now</b><span className="hint">${g.last ? 'Last left ' + fmtD(leftOn(g.last)) : 'No stays yet'}</span>`}
        </section>
        <section className=${'tn-fact' + (bal > 0 ? ' bad' : '')}>
          <span className="tn-l">Balance</span>
          <b className="mono">${bal > 0 ? money(bal) : 'Settled'}</b>
          <span className="hint">${bal > 0 ? g.bills.filter(b => b.status === 'Unpaid').length + ' unpaid bill(s)' : 'Nothing to collect'}</span>
          ${bal > 0 && html`<button type="button" className="tn-link" onClick=${() => collect(t)}>Collect in Billing</button>`}
        </section>
        <section className="tn-fact">
          <span className="tn-l">With us</span>
          <b>${g.visits} stay${g.visits === 1 ? '' : 's'} · ${g.nightsTotal} night${g.nightsTotal === 1 ? '' : 's'}</b>
          <span className="hint">Paid to date ${money(g.paid)}</span>
        </section>
      </div>

      <h3 className="tn-h">Stays <span className="rp-n">${g.stays.length}</span></h3>
      <${Tbl} empty="No stays yet." rows=${g.stays} sizes=${[5, 10, 25]} reset=${t.id} cols=${[
        ['Unit', a => stayText(a)],
        ['Stay', a => fmtD(a.in) + ' → ' + fmtD(a.out)],
        ['Nights', a => nights(a.in, a.out)],
        ['Status', a => html`<${Badge} t=${a.status}/>`],
        ['Front desk', a => html`<div className="hint">
          ${a.cin_at && html`<div>In ${fmtDT(a.cin_at)}${a.cin_by ? ' by ' + a.cin_by : ''}</div>`}
          ${a.cout_at && html`<div>Out ${fmtDT(a.cout_at)}${a.cout_by ? ' by ' + a.cout_by : ''}</div>`}
          ${!a.cin_at && !a.cout_at && '–'}
        </div>`],
      ]}/>
      <h3 className="tn-h">Bills <span className="rp-n">${g.bills.length}</span></h3>
      <${Tbl} empty="No bills." rows=${g.bills} sizes=${[5, 10, 25]} reset=${t.id} cols=${[
        ['Date', b => fmtD(b.date)],
        ['Description', b => b.desc],
        ['Amount', b => html`<span className="mono">${money(b.amt)}</span>`],
        ['Status', b => html`<div className="row"><${Badge} t=${b.status}/>${b.method && html`<${Badge} t=${b.method}/>`}</div>`],
      ]}/>
    </article>`;
  };

  return html`<${Page} title="Tenant Records">
    <div className=${'card inbox tn' + (picked ? ' open' : '')}>
      <div className="ib-list">
        <div className="tabs tn-tabs" role="group" aria-label="Filter tenants">
          ${FILTERS.filter(([k]) => k === 'all' || counts[k] > 0 || tab === k).map(([k, l]) => html`<button key=${k} aria-pressed=${tab === k}
            onClick=${() => { setTab(k); setSelId(''); }}>${l} (${counts[k]})</button>`)}
        </div>
        <div className="tn-addrow">
          <label className="ib-search"><${Ic} n="search" s=${15}/>
            <input type="search" value=${q} onInput=${e => setQ(e.target.value)} placeholder="Search name, phone, email" aria-label="Search tenants"/>
          </label>
          <${Btn} onClick=${add} title="Add tenant"><${Ic} n="plus" s=${16}/> Add<//>
        </div>
        ${rows.length
          ? html`<ul className="ib-items">${rows.map(Item)}</ul>${pg.node}`
          : html`<p className="ib-empty">${needle ? 'No tenant matches your search.' : tab === 'all' ? 'No tenants yet.' : 'Nobody here right now.'}</p>`}
      </div>
      <div className="ib-view">
        ${cur ? Profile(cur) : html`<div className="ib-none"><${Ic} n="user" s=${28}/><p>Pick a tenant to see their profile.</p></div>`}
      </div>
    </div>
    ${node}
  <//>`;
}
