// Billing & Payments (both roles), as a cashier.
//  - To collect: guests who owe on the left; on the right the chosen guest's unpaid bills (tick which to pay),
//    Cash (with change) or GCash (with ref no.), and one "Record payment" for all ticked bills → one receipt.
//  - Payments: every payment (bills paid together are one receipt). All bills: the full list (admin edits here).
//  - Charge requests: employees ask, the admin approves.
// Admin adds, edits and deletes charges; the employee records payments and requests charges (the server enforces it).
import { html, useState, useEffect } from '../../lib/react.js';
import { Badge, Ic, Page, Tbl, Btn, useModal, usePage, initials, ask } from '../../components/index.js';
import { money, fmtD, today } from '../../lib/format.js';
import { tenantName, roomName, billMath, isStayBill, activeStay, unitPlace, isLate, limitsOf } from '../../lib/data.js';
import { feeUnit } from '../../lib/amenities.js';
import { PAPERS, printPrefs, savePrintPrefs, printDoc } from '../../lib/print.js';
import { act } from '../../lib/api.js';

const GCASH_REF = /^[A-Za-z0-9]{6,20}$/;
// A guest is one tenant record (or, for old bills without one, one name).
const gkey = b => (b.tid ? 't:' + b.tid : 'n:' + String(b.tenant || '').toLowerCase());
const sum = l => l.reduce((s, b) => s + Number(b.amt || 0), 0);
const round2 = n => Math.round(n * 100) / 100;

// Receipt for one payment: a single bill, or several bills paid together (same rcpt).
function Receipt({ c, bills, onClose }) {
  const { db } = c;
  const s = db.settings || {};
  const b = bills[0];
  const no = b.rcpt || b.id;
  const total = sum(bills);

  useEffect(() => {
    const k = e => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // The print rules (css/responsive.css) print only the open dialog, so this prints just the receipt.
  const [paper, setPaper] = useState(printPrefs().receipt);
  const print = () => {
    savePrintPrefs({ receipt: paper });
    printDoc({ paper, orient: 'portrait', small: true, footer: (s.name || 'Tuluyan Inn') + ' · Receipt ' + no, file: 'Receipt ' + no });
  };
  const line = (l, v) => html`<div className="row" style=${{ justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--bd)' }}>
    <span style=${{ color: 'var(--mut)' }}>${l}</span><span style=${{ textAlign: 'right' }}>${v}</span>
  </div>`;
  const where = x => {
    const a = x.alloc ? db.allocs.find(y => y.id === x.alloc) : null;
    return (a || x.room) ? unitPlace(db, a ? a.room : x.room, a ? a.bed : x.bed) : '';
  };

  return html`<div className="ov" onClick=${onClose}>
    <div className="modal receipt" role="dialog" aria-modal="true" aria-label="Official receipt" onClick=${e => e.stopPropagation()}>
      <div style=${{ textAlign: 'center', marginBottom: 12 }}>
        <div className="logo" style=${{ padding: 0 }}>${s.name || 'Tuluyan Inn'}</div>
        <div style=${{ fontSize: 13, color: 'var(--mut)' }}>${[s.phone, s.email].filter(Boolean).join(' · ')}</div>
        <h2 style=${{ margin: '12px 0 0' }}>Payment receipt</h2>
      </div>
      ${line('Receipt no.', html`<span className="mono">${no}</span>`)}
      ${line('Date paid', fmtD(b.paid_at || b.date))}
      ${line('Received from', b.tenant || tenantName(db, b.tid))}
      ${line('Method', b.method || '–')}
      ${b.method === 'GCash' && line('GCash ref. no.', html`<span className="mono">${b.refno || '–'}</span>`)}
      ${line('Received by', b.recv_by || '–')}
      <div className="rc-items">
        ${bills.map(x => {
          const math = billMath(db, x);
          return html`<div key=${x.id} className="rc-item">
            <div><b>${x.desc}</b>
              ${math && math.ok && html`<div className="hint">${math.text}</div>`}
              ${where(x) && html`<div className="hint">${where(x)} · charged ${fmtD(x.date)}</div>`}</div>
            <span className="mono">${money(x.amt)}</span>
          </div>`;
        })}
      </div>
      <div className="row" style=${{ justifyContent: 'space-between', padding: '12px 0' }}>
        <b>Amount paid</b><span className="price mono">${money(total)}</span>
      </div>
      <p style=${{ textAlign: 'center', fontSize: 12, color: 'var(--mut)' }}>Thank you for staying with us.</p>
      <div className="row end noprint">
        <label className="rc-paper">Paper
          <select value=${paper} onChange=${e => setPaper(e.target.value)}>
            ${PAPERS.map(p => html`<option key=${p[0]} value=${p[0]}>${p[1]}</option>`)}
          </select>
        </label>
        <button type="button" className="btn ghost" onClick=${onClose}>Close</button>
        <button type="button" className="btn" onClick=${print}><${Ic} n="print" s=${16}/> Print</button>
      </div>
    </div>
  </div>`;
}

export default function Billing(c) {
  const { db, role, user } = c;
  const adm = role === 'admin';
  const [sm, node] = useModal();
  // "Collect" from a tenant profile, the dashboard or check-out opens this page on that guest.
  // Matched by tenant id (names are not unique); by name only for old bills without one. Used once.
  const [want, setWant] = useState(() => (c.sel && c.sel.billing ? { name: c.sel.billing, tid: c.sel.billingTid || '' } : null));
  useEffect(() => { if (c.sel) c.setSel(''); }, []);
  const [view, setView] = useState(() => (c.sel && c.sel.billingView) || 'collect');
  const [q, setQ] = useState('');
  const [selKey, setSelKey] = useState('');
  // Ticks belong to one guest: the bills they had when shown start ticked; bills that arrive later start un-ticked.
  const [ticks, setTicks] = useState({ key: '', on: {} });
  const [method, setMethod] = useState('Cash');
  const [recv, setRecv] = useState('');
  const [refno, setRefno] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null); // receipt no. or bill id
  const [guide, setGuide] = useState(false);

  const who = b => b.tenant || tenantName(db, b.tid);
  const unpaid = db.bills.filter(b => b.status === 'Unpaid');
  const outstanding = sum(unpaid);
  const m = today().slice(0, 7);
  const collectedMonth = sum(db.bills.filter(b => b.status === 'Paid' && String(b.paid_at || '').slice(0, 7) === m));
  // Employee: what they collected today, to match the cash drawer. Matched by account id (older payments only have the name).
  const mine = b => (b.recv_id ? b.recv_id === String(user && user.id) : b.recv_by === (user && user.name));
  const mineToday = sum(db.bills.filter(b => b.status === 'Paid' && b.paid_at === today() && mine(b)));

  // ----- guests who owe -----
  const owing = Object.values(unpaid.reduce((g, b) => {
    const k = gkey(b);
    g[k] = g[k] || { key: k, tid: b.tid, name: who(b), bills: [] };
    g[k].bills.push(b);
    return g;
  }, {})).map(g => {
    const t = g.tid && db.tenants.find(x => x.id === g.tid);
    const stays = db.allocs.filter(a => (g.tid ? a.tid === g.tid : a.tenant === g.name));
    const live = stays.find(a => a.status === 'Checked In') || stays.find(activeStay);
    const left = stays.filter(a => a.status === 'Checked Out').sort((a, b) => String(b.cout_at || b.out).localeCompare(String(a.cout_at || a.out)))[0];
    return { ...g, t, live, left, total: sum(g.bills), bills: g.bills.sort((a, b) => String(a.date).localeCompare(String(b.date))) };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const needle = q.trim().toLowerCase();
  const list = owing.filter(g => !needle || [g.name, g.t && g.t.phone, g.t && g.t.email, ...g.bills.map(b => b.desc)].join(' ').toLowerCase().includes(needle));
  const pg = usePage(list.length, { reset: q });
  const wanted = want && (want.tid ? owing.find(g => g.key === 't:' + want.tid) : owing.find(g => g.name.toLowerCase() === want.name.toLowerCase()));
  const picked = list.find(g => g.key === selKey) || (!selKey && wanted) || null;
  const cur = picked || list[pg.start] || null;
  const pick = k => { setWant(null); setSelKey(k); };
  // A new guest on screen: fresh ticks and an empty cash / GCash form.
  useEffect(() => {
    if (!cur) return;
    setTicks({ key: cur.key, on: Object.fromEntries(cur.bills.map(b => [b.id, true])) });
    setRecv(''); setRefno('');
  }, [cur && cur.key]);
  const known = cur && ticks.key === cur.key;
  const isOn = b => (known ? !!ticks.on[b.id] : true);
  const isNew = b => known && !(b.id in ticks.on);
  // A guest shown automatically (first in the list) is pinned as soon as the cashier touches the panel,
  // so the automatic refresh re-sorting the list can never switch the guest mid-payment.
  const pin = () => { if (cur && !selKey) setSelKey(cur.key); };

  const tenants = [...db.tenants].sort((a, b) => a.name.localeCompare(b.name));
  // The admin adds the bill right away; the employee's charge goes to the admin as a request.
  const url = adm ? '/bills' : '/creq';
  const sent = what => (adm ? what + ' added for ' : 'Request sent to the admin: ' + what + ' for ');
  const tenantField = { k: 'tid', l: 'Tenant', t: 'select', o: tenants.map(t => [t.id, t.name + (t.phone ? ' · ' + t.phone : '')]) };
  const addCharge = () => sm({
    title: adm ? 'Add charge' : 'Request a charge',
    note: adm
      ? 'For extras such as laundry, damages or a late check-out. Stay bills are created automatically.'
      : 'For extras such as laundry, damages or a late check-out. The admin approves it, then the bill appears here ready to collect.',
    fields: [tenantField, { k: 'desc', l: 'Description' }, { k: 'amt', l: 'Amount', t: 'number', min: 0, step: '0.01' }],
    init: cur && cur.tid ? { tid: cur.tid } : undefined,
    cta: adm ? 'Add charge' : 'Send to admin',
    onSave: async v => {
      const r = await act(c, 'POST', url, { tid: v.tid, desc: String(v.desc || '').trim(), amt: +v.amt }, sent('Charge') + tenantName(db, v.tid));
      if (r) sm(null);
    },
  });

  // One of the hotel's standard fees (Settings → Hotel), times how many hours / nights / persons.
  const fees = (db.settings && db.settings.fees) || [];
  const UNIT = { hour: 'hour', night: 'night', person: 'person' };
  const qtyOf = (f, v) => (f.u === 'once' ? 1 : Math.max(1, Math.floor(+v.qty || 1)));
  const addFee = () => sm({
    title: adm ? 'Add standard fee' : 'Request a standard fee',
    note: 'Amounts come from Settings → Hotel, so every guest is charged the same.' + (adm ? '' : ' The admin approves it first.'),
    fields: [
      tenantField,
      { k: 'fee', l: 'Fee', t: 'select', o: fees.map((f, i) => [String(i), f.n + ' – ' + money(f.a) + feeUnit(f.u)]) },
      { k: 'qty', l: 'How many', t: 'number', min: 1, step: 1, help: 'Hours, nights or persons for fees charged that way. Ignored for one-time fees.' },
    ],
    init: { fee: '0', qty: 1, ...(cur && cur.tid ? { tid: cur.tid } : {}) },
    extra: v => {
      const f = fees[+v.fee];
      if (!f) return null;
      const n = qtyOf(f, v);
      return html`<div className="card" style=${{ background: 'var(--pri2)', borderColor: 'transparent', marginBottom: 12 }}>
        <div className="row" style=${{ justifyContent: 'space-between' }}><span style=${{ color: 'var(--mut)', fontSize: 13 }}>Charge</span>
          <b className="mono">${money(f.a * n)}</b></div>
        ${n > 1 && html`<div className="hint">${money(f.a)} × ${n} ${UNIT[f.u]}s</div>`}
      </div>`;
    },
    cta: adm ? 'Add charge' : 'Send to admin',
    onSave: async v => {
      const f = fees[+v.fee];
      if (!f) return c.say('Choose a fee');
      const n = qtyOf(f, v);
      const desc = f.n + (n > 1 ? ' (' + n + ' ' + UNIT[f.u] + 's)' : '');
      const r = await act(c, 'POST', url, { tid: v.tid, desc, amt: Math.round(f.a * n * 100) / 100 }, sent(desc) + tenantName(db, v.tid));
      if (r) sm(null);
    },
  });

  const edit = b => sm({
    title: 'Edit charge',
    note: who(b) + ' · charged ' + fmtD(b.date),
    fields: [{ k: 'desc', l: 'Description' }, { k: 'amt', l: 'Amount', t: 'number', min: 0, step: '0.01' }],
    init: { desc: b.desc, amt: b.amt },
    onSave: async v => {
      const r = await act(c, 'PUT', '/bills/' + b.id, { desc: String(v.desc || '').trim(), amt: +v.amt }, 'Charge updated');
      if (r) sm(null);
    },
  });
  const del = b => sm({
    title: 'Delete this ' + (b.status === 'Paid' ? 'paid ' : '') + 'bill?',
    note: who(b) + ' · ' + b.desc + ' · ' + money(b.amt) + (b.status === 'Paid' ? '. The payment will no longer count in reports.' : ''),
    cta: 'Delete',
    onSave: () => { sm(null); act(c, 'DELETE', '/bills/' + b.id, undefined, 'Bill deleted'); },
  });

  // ----- the cashier -----
  const ticked = cur ? cur.bills.filter(isOn) : [];
  const due = round2(sum(ticked));
  const cash = Number(recv || 0);
  const hasRecv = method === 'Cash' && recv !== '';
  const refOk = GCASH_REF.test(refno.trim());
  const blocker = !ticked.length ? 'Tick at least one bill'
    : method === 'GCash' && !refOk ? 'Enter the GCash reference number'
    : hasRecv && cash < due ? 'Cash received is less than the total' : '';
  // Confirm first: who pays, how much, which bills and the change, then record it.
  const collect = () => {
    if (blocker) return c.say(blocker);
    const name = cur ? cur.name : 'the guest';
    ask(sm, {
      title: 'Record ' + money(due) + ' ' + (method === 'GCash' ? 'GCash' : 'cash') + ' from ' + name + '?',
      note: ticked.length + ' bill' + (ticked.length === 1 ? '' : 's') + ': ' + ticked.map(b => b.desc).join('; ') + '.'
        + (method === 'GCash' ? ' GCash ref. ' + refno.trim() + '.' : hasRecv ? ' Cash received ' + money(cash) + ', change ' + money(cash - due) + '.' : '')
        + ' One receipt is made' + (adm ? '.' : ' and the admin is notified.'),
      cta: 'Record payment',
    }, record);
  };
  const record = async () => {
    setBusy(true);
    const r = await act(c, 'POST', '/bills/pay', { ids: ticked.map(b => b.id), total: due, method, refno: method === 'GCash' ? refno.trim() : '' },
      'Payment of ' + money(due) + ' recorded' + (hasRecv && cash > due ? ' · change ' + money(cash - due) : '') + (adm ? '' : ' · admin notified'));
    setBusy(false);
    if (r && r.rcpt) { setReceipt(r.rcpt); pick(''); setMethod('Cash'); }
  };

  const Item = (g, i) => html`<li key=${g.key} className=${pg.node && !pg.on(i) ? 'pg-off' : undefined}>
    <button type="button" className="ib-item tn-item" aria-current=${cur && cur.key === g.key ? 'true' : undefined} onClick=${() => pick(g.key)}>
      <span className="ib-av tn-av" aria-hidden="true">${initials(g.name)}</span>
      <span className="tn-main">
        <span className="ib-top"><strong>${g.name}</strong><b className="mono bl-owe">${money(g.total)}</b></span>
        <span className="hint">${g.bills.length} bill${g.bills.length === 1 ? '' : 's'} · ${g.live
          ? (g.live.status === 'Checked In' ? 'staying, ' : 'reserved, ') + roomName(db, g.live.room) + ' ' + g.live.bed
          : g.left ? 'left ' + fmtD(String(g.left.cout_at || g.left.out).slice(0, 10)) : 'no stay'}</span>
        ${g.bills.some(b => isLate(db, 'bills', b.id)) && html`<span className="bl-late" title=${'Unpaid for over ' + limitsOf(db).billDays + ' days'}><${Badge} t="Overdue"/></span>`}
      </span>
    </button>
  </li>`;

  const Cashier = g => html`<article className="ib-msg bl-cash" aria-label=${'Collect from ' + g.name} onPointerDownCapture=${pin} onFocusCapture=${pin}>
    <header className="ib-head">
      <button type="button" className="btn ghost sm ib-back" onClick=${() => pick('')}><${Ic} n="arrow" s=${14}/> All guests</button>
      <div className="ib-who">
        <span className="ib-av tn-av lg" aria-hidden="true">${initials(g.name)}</span>
        <div><h2>${g.name}</h2>
          <div className="tn-contact">
            ${g.t && g.t.phone && html`<span><${Ic} n="phone" s=${13}/>${g.t.phone}</span>`}
            ${g.live && html`<span><${Ic} n="bed" s=${13}/>${g.live.status === 'Checked In' ? 'Staying' : 'Reserved'} · ${unitPlace(db, g.live.room, g.live.bed)}</span>`}
            ${!g.live && g.left && html`<span><${Ic} n="out" s=${13}/>Left ${fmtD(String(g.left.cout_at || g.left.out).slice(0, 10))}</span>`}
          </div></div>
      </div>
      <div className="bl-owes"><span className="tn-l">Owes</span><b className="mono">${money(g.total)}</b></div>
    </header>

    <div className="bl-split">
    <fieldset className="bl-bills">
      <legend className="tn-l">Bills to pay · ${ticked.length} of ${g.bills.length} ticked</legend>
      ${g.bills.map(b => {
        const math = billMath(db, b);
        return html`<label key=${b.id} className=${'bl-bill' + (isOn(b) ? '' : ' off')}>
          <input type="checkbox" checked=${isOn(b)} onChange=${e => { const on = e.target.checked; setTicks(t => ({ key: g.key, on: { ...(t.key === g.key ? t.on : {}), [b.id]: on } })); }}/>
          <span className="bl-what"><span><${Badge} t=${isStayBill(b) ? 'Stay' : 'Extra charge'}/>${isLate(db, 'bills', b.id) && html` <${Badge} t="Overdue"/>`} ${b.desc}</span>
            <span className="hint">Charged ${fmtD(b.date)}${math ? ' · ' + math.text : ''}${isNew(b) ? html` · <b className="bl-new">New, not ticked</b>` : ''}</span></span>
          <b className="mono">${money(b.amt)}</b>
          ${adm && html`<span className="bl-mini">
            <button type="button" className="tn-link" onClick=${e => { e.preventDefault(); edit(b); }}>Edit</button>
            <button type="button" className="tn-link bad" onClick=${e => { e.preventDefault(); del(b); }}>Delete</button></span>`}
        </label>`;
      })}
    </fieldset>

    <div className="bl-pay">
      <div className="bl-total"><span>Total to collect</span><b className="mono">${money(due)}</b></div>
      <div className="rmg-status bl-method" role="group" aria-label="Payment method">
        ${['Cash', 'GCash'].map(x => html`<button type="button" key=${x} className="inf" aria-pressed=${method === x} onClick=${() => setMethod(x)}>${x}</button>`)}
      </div>
      ${method === 'Cash'
        ? html`<label className="bl-in">Cash received (optional)
            <input type="number" min="0" step="0.01" inputMode="decimal" value=${recv} onInput=${e => setRecv(e.target.value)} placeholder=${String(due)}/></label>
          ${hasRecv && html`<div className=${'bl-change ' + (cash >= due ? 'ok' : 'bad')} aria-live="polite">
            <span>${cash >= due ? 'Change' : 'Short by'}</span><b className="mono">${money(Math.abs(cash - due))}</b></div>`}`
        : html`<label className="bl-in">GCash reference no.
            <input value=${refno} onInput=${e => setRefno(e.target.value)} placeholder="6–20 letters or numbers" autoComplete="off"/></label>
          ${refno && !refOk && html`<p className="hint" style=${{ color: 'var(--bad)', margin: 0 }}>Use the 6–20 letters or numbers on the GCash receipt.</p>`}`}
      <${Btn} c="bl-go" disabled=${busy || !!blocker} title=${blocker || undefined} onClick=${collect}>
        <${Ic} n="check" s=${16}/> ${busy ? 'Recording…' : 'Record payment · ' + money(due)}<//>
      ${blocker && html`<p className="hint bl-why">${blocker}.</p>`}
      <p className="hint bl-why">You get one receipt for all ticked bills.${adm ? '' : ' The admin is notified.'}</p>
    </div>
    </div>
  </article>`;

  // ----- payments (grouped by receipt) -----
  const paid = db.bills.filter(b => b.status === 'Paid');
  const payments = Object.values(paid.reduce((g, b) => {
    const k = b.rcpt || b.id;
    g[k] = g[k] || { id: k, bills: [] };
    g[k].bills.push(b);
    return g;
  }, {})).map(p => ({ ...p, b: p.bills[0], total: sum(p.bills) }))
    .filter(p => !needle || [who(p.b), p.b.refno, p.b.method, p.b.recv_by, ...p.bills.map(b => b.desc)].join(' ').toLowerCase().includes(needle))
    .sort((a, b) => String(b.b.paid_at).localeCompare(String(a.b.paid_at)) || String(b.id).localeCompare(String(a.id)));
  const payCols = [
    ['Paid on', p => fmtD(p.b.paid_at)],
    ['Guest', p => html`<b>${who(p.b)}</b>`],
    ['For', p => html`<div>${p.bills.length === 1 ? p.b.desc : p.bills.length + ' bills'}${p.bills.length > 1 && html`<div className="hint">${p.bills.map(b => b.desc).join(' · ')}</div>`}</div>`],
    ['Method', p => html`<div><${Badge} t=${p.b.method || '–'}/>${p.b.refno && html`<div className="hint mono">Ref ${p.b.refno}</div>`}</div>`],
    ['Received by', p => html`<span>${p.b.recv_by || '–'}${mine(p.b) ? html` <span className="hint">(you)</span>` : ''}</span>`],
    ['Amount', p => html`<b className="mono">${money(p.total)}</b>`],
    ['', p => html`<${Btn} c="ghost" onClick=${() => setReceipt(p.id)}><${Ic} n="print" s=${14}/> Receipt<//>`],
  ];

  // ----- all bills -----
  const allRows = db.bills
    .filter(b => !needle || [who(b), b.desc, b.refno, b.method].join(' ').toLowerCase().includes(needle))
    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'Unpaid' ? -1 : 1) || String(b.paid_at || b.date).localeCompare(String(a.paid_at || a.date)));
  const billCols = [
    ['Charged', b => fmtD(b.date)],
    ['Guest', b => html`<b>${who(b)}</b>`],
    ['Description', b => {
      const math = billMath(db, b);
      return html`<div><div className="row" style=${{ gap: 6, flexWrap: 'nowrap', alignItems: 'baseline' }}><${Badge} t=${isStayBill(b) ? 'Stay' : 'Extra charge'}/><span>${b.desc}</span></div>
        ${math && html`<div className="bmath" style=${{ color: math.ok ? 'var(--mut)' : 'var(--warn)' }}>${math.text}</div>`}</div>`;
    }],
    ['Amount', b => html`<b className="mono">${money(b.amt)}</b>`],
    ['Status', b => html`<div className="row"><${Badge} t=${b.status}/>${b.status === 'Paid' && b.method && html`<${Badge} t=${b.method}/>`}${b.status === 'Unpaid' && isLate(db, 'bills', b.id) && html`<span title=${'Unpaid for over ' + limitsOf(db).billDays + ' days'}><${Badge} t="Overdue"/></span>`}</div>`],
    ['', b => html`<div className="row">
      ${b.status === 'Unpaid'
        ? html`<${Btn} key="c" onClick=${() => { setView('collect'); pick(gkey(b)); }}>Collect<//>${adm && html`<${Btn} key="e" c="ghost" onClick=${() => edit(b)}>Edit<//>`}`
        : html`<${Btn} c="ghost" onClick=${() => setReceipt(b.rcpt || b.id)}>Receipt<//>`}
      ${adm && html`<${Btn} c="ghost" onClick=${() => del(b)}>Delete<//>`}
    </div>`],
  ];

  // ----- charge requests (employee asks, admin approves) -----
  const creq = db.creq || [];
  const reqOrder = { Pending: 0, Approved: 1, Declined: 2 };
  const reqs = [...creq].sort((a, b) => (reqOrder[a.status] ?? 3) - (reqOrder[b.status] ?? 3) || String(b.date).localeCompare(String(a.date)));
  const reqPending = creq.filter(r => r.status === 'Pending').length;
  const isMine = r => r.by_id === String(user && user.id);
  const approve = r => sm({
    title: 'Approve charge request',
    note: 'Asked by ' + r.by + ' on ' + fmtD(r.date) + '. You can correct the description or amount first. The bill is created and ' + r.by + ' is notified to collect it.',
    fields: [{ k: 'desc', l: 'Description' }, { k: 'amt', l: 'Amount', t: 'number', min: 0, step: '0.01' }],
    init: { desc: r.desc, amt: r.amt },
    extra: () => html`<p className="hint" style=${{ marginTop: -4 }}>Tenant: <b>${r.tenant}</b></p>`,
    cta: 'Approve',
    onSave: async v => {
      const x = await act(c, 'PUT', '/creq/' + r.id, { status: 'Approved', desc: String(v.desc || '').trim(), amt: +v.amt }, 'Approved · bill added, ' + r.by + ' notified');
      if (x) sm(null);
    },
  });
  const decline = r => sm({
    title: 'Decline this charge request?',
    note: r.tenant + ' · ' + r.desc + ' · ' + money(r.amt) + '. ' + r.by + ' is notified.',
    fields: [{ k: 'reason', l: 'Reason (optional)', opt: 1, ph: 'e.g. Laundry is free for monthly guests' }],
    cta: 'Decline', danger: true,
    onSave: async v => {
      const x = await act(c, 'PUT', '/creq/' + r.id, { status: 'Declined', reason: String(v.reason || '').trim() }, 'Declined · ' + r.by + ' notified');
      if (x) sm(null);
    },
  });
  const withdraw = r => sm({
    title: adm ? 'Remove this request?' : 'Withdraw this request?',
    note: r.tenant + ' · ' + r.desc + ' · ' + money(r.amt),
    cta: adm ? 'Delete' : 'Withdraw', danger: true,
    onSave: async () => { if (await act(c, 'DELETE', '/creq/' + r.id, undefined, adm ? 'Request removed' : 'Request withdrawn')) sm(null); },
  });
  const reqCols = [
    ['Asked', r => html`<div>${fmtD(r.date)}<div className="hint">by ${isMine(r) ? 'you' : r.by}</div></div>`],
    ['Tenant', r => html`<b>${r.tenant}</b>`],
    ['Charge', r => r.desc],
    ['Amount', r => html`<b className="mono">${money(r.amt)}</b>`],
    ['Status', r => html`<div><${Badge} t=${r.status}/>${r.decided_by && html`<div className="hint">by ${r.decided_by}</div>`}${r.reason && html`<div className="res-note" title=${r.reason}>${r.reason}</div>`}</div>`],
    ['', r => html`<div className="row">
      ${adm && r.status === 'Pending' && html`<${Btn} key="ok" onClick=${() => approve(r)}>Approve<//><${Btn} key="no" c="ghost" onClick=${() => decline(r)}>Decline<//>`}
      ${!adm && r.status === 'Pending' && isMine(r) && html`<${Btn} c="ghost" onClick=${() => withdraw(r)}>Withdraw<//>`}
      ${!adm && r.status === 'Pending' && !isMine(r) && html`<span className="hint">Waiting for admin</span>`}
      ${adm && r.status !== 'Pending' && html`<${Btn} c="ghost" onClick=${() => withdraw(r)}>Remove<//>`}
    </div>`],
  ];

  const VIEWS = [
    ['collect', 'To collect', owing.length],
    ['payments', 'Payments', null],
    ['all', 'All bills', null],
    ['req', 'Charge requests', reqPending],
  ];
  const rbills = receipt ? db.bills.filter(b => b.status === 'Paid' && (b.rcpt === receipt || b.id === receipt)) : [];

  return html`<${Page} title="Billing & Payments">
    <div className="card uc-bar bl-bar">
      <div className="bl-figs">
        <span><span className="tn-l">Outstanding</span><b className="mono">${money(outstanding)}</b><span className="hint">${owing.length} guest${owing.length === 1 ? '' : 's'} owe</span></span>
        ${adm
          ? html`<span><span className="tn-l">Collected this month</span><b className="mono">${money(collectedMonth)}</b><span className="hint">counted on the day paid</span></span>`
          : html`<span><span className="tn-l">I collected today</span><b className="mono">${money(mineToday)}</b><span className="hint">should match your cash + GCash</span></span>`}
      </div>
      <div className="row bl-acts">
        ${fees.length > 0 && html`<${Btn} c="ghost" onClick=${addFee}><${Ic} n="card" s=${16}/> ${adm ? 'Standard fee' : 'Request standard fee'}<//>`}
        <${Btn} onClick=${addCharge}><${Ic} n="plus" s=${16}/> ${adm ? 'Add charge' : 'Request a charge'}<//>
        <button type="button" className="uc-more" aria-expanded=${guide} aria-label="How billing works" title="How billing works" onClick=${() => setGuide(!guide)}>?</button>
      </div>
      <div className="lg-chips bl-views" role="group" aria-label="Show">
        ${VIEWS.map(([k, l, n]) => html`<button type="button" key=${k} aria-pressed=${view === k} className=${k === 'req' && n ? 't-warn' : ''}
          onClick=${() => { setView(k); setQ(''); }}>${l}${n !== null ? html` <span>${n}</span>` : ''}</button>`)}
      </div>
      ${guide && html`<ol className="bl-guide hint">
        <li><b>Stay bills are automatic</b> when a stay is allocated or a reservation approved: nights × nightly rate (or the monthly rate per 30 nights).</li>
        <li><b>Extra charges:</b> the admin adds them; employees request them and the admin approves.</li>
        <li><b>Collect:</b> pick the guest, tick the bills, choose Cash (type what they gave to see the change) or GCash (type the ref no.), then Record payment. One receipt covers all ticked bills.</li>
        <li><b>Totals and Reports</b> count money on the day it was paid. Paid bills can no longer be edited.</li>
      </ol>`}
    </div>

    ${view === 'collect' && html`<div className=${'card inbox tn' + (picked ? ' open' : '')}>
      <div className="ib-list">
        <label className="ib-search"><${Ic} n="search" s=${15}/>
          <input type="search" value=${q} onInput=${e => setQ(e.target.value)} placeholder="Search guest or bill" aria-label="Search guests who owe"/></label>
        ${list.length
          ? html`<ul className="ib-items">${list.map(Item)}</ul>${pg.node}`
          : html`<p className="ib-empty">${needle ? 'No guest matches your search.' : 'Nothing to collect. Every bill is paid.'}</p>`}
      </div>
      <div className="ib-view">
        ${cur ? Cashier(cur) : html`<div className="ib-none"><${Ic} n="card" s=${28}/><p>${owing.length ? 'Pick a guest to collect from.' : 'All bills are paid.'}</p></div>`}
      </div>
    </div>`}

    ${view !== 'collect' && html`<div className="card">
      ${view !== 'req' && html`<label className="ib-search bl-q"><${Ic} n="search" s=${15}/>
        <input type="search" value=${q} onInput=${e => setQ(e.target.value)} placeholder="Search guest, description or ref no." aria-label="Search"/></label>`}
      ${view === 'payments' && html`<${Tbl} rows=${payments} cols=${payCols} reset=${q} empty=${needle ? 'No payment matches your search.' : 'No payments yet.'}/>`}
      ${view === 'all' && html`<${Tbl} rows=${allRows} cols=${billCols} reset=${q} empty=${needle ? 'No bill matches your search.' : 'No bills.'}/>`}
      ${view === 'req' && html`<p className="hint" style=${{ marginTop: 0 }}>${adm ? 'Extra charges employees asked for. Approve (you may correct the amount) and the bill is created for them to collect.' : 'Extra charges you asked the admin for. Once approved, the bill shows under To collect.'}</p>
        <${Tbl} rows=${reqs} cols=${reqCols} empty="No charge requests."/>`}
    </div>`}

    ${rbills.length > 0 && html`<${Receipt} c=${c} bills=${rbills} onClose=${() => setReceipt(null)}/>`}
    ${node}
  <//>`;
}
