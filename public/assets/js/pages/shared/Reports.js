// Reports (admin only): occupancy, visitors, front desk work and money, for any period.
// Layout: one toolbar (report, period, print/Excel) → number tiles → charts side by side → the full table, folded.
import { html, useState, useEffect } from '../../lib/react.js';
import { Badge, Ic, Page, Tbl, Stat, Bars, Btn, usePrint } from '../../components/index.js';
import { money, fmtD, nights, today, dd, addDays, ymd } from '../../lib/format.js';
import { roomName, inRange, periodRange, usedSpan, unitOf, unitPlace } from '../../lib/data.js';
import { exportXLSX } from '../../lib/xlsx.js';

const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['custom', 'Custom']];

const pad = n => String(n).padStart(2, '0');
const diff = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5);
const pct = x => (x * 100).toFixed(1) + '%';
const short = v => money(v).replace(/\.00$/, '');
const monthLabel = m => new Date(m + '-01T00:00').toLocaleDateString('en-PH', { month: 'short', year: 'numeric' });
const monthsBetween = (from, to) => {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    const k = y + '-' + pad(m);
    out.push(k);
    if (k >= end) break;
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out.slice(-24);
};
// Local day of a time: "2026-11-27 02:01" (local) or an ISO time in UTC ("2026-11-30T07:02:17+00:00").
const dayOf = t => {
  const s = String(t || '');
  if (!s) return '';
  if (!s.includes('T')) return s.slice(0, 10);
  const d = new Date(s);
  return isNaN(d) ? '' : ymd(d);
};
const countBy = (list, key) => Object.entries(list.reduce((m, x) => { const k = key(x); m[k] = (m[k] || 0) + 1; return m; }, {}))
  .sort((a, b) => b[1] - a[1]);
const countBars = list => { const mx = Math.max(1, ...list.map(x => x[1])); return list.map(([l, n]) => ({ l, p: n / mx * 100, t: n })); };

export default function Reports(c) {
  const { db, role } = c;
  const adm = role === 'admin';
  const tabs = adm ? ['Occupancy', 'Visitors', 'Front desk', 'Financial'] : ['Occupancy', 'Visitors', 'Front desk'];
  // Opened from a dashboard chart bar: c.sel = { report: 'Financial', from, to } shows that report for those days.
  const want = c.sel && c.sel.report ? c.sel : null;
  const [tab, setTab] = useState(() => (want ? want.report : 'Occupancy'));
  const [pk, setPk] = useState(() => (want ? (want.from === today() && want.to === today() ? 'today' : 'custom') : 'month'));
  const [cf, setCf] = useState(() => (want && want.from) || dd(-29));
  const [ct, setCt] = useState(() => (want && want.to) || today());
  useEffect(() => { if (want) c.setSel(''); }, []);
  const t = tabs.includes(tab) ? tab : 'Occupancy';
  const pickTab = x => setTab(x);

  let [from, to] = periodRange(pk, cf, ct);
  if (from > to) [from, to] = [to, from];
  const days = diff(from, to) + 1;
  const periodText = from === to ? fmtD(from) : fmtD(from) + ' – ' + fmtD(to);
  const tenant = id => db.tenants.find(x => x.id === id) || {};
  const inP = d => !!d && inRange(d, from, to);

  // ---------- Occupancy: bed-nights really used in the period (same rule as the dashboard chart) ----------
  // Past nights count real check-ins and check-outs; nights after tonight are the forecast from bookings.
  const endEx = addDays(to, 1); // period is [from, to]; nights are [start, end)
  const t0 = today();
  const bedNights = a => {
    const x = usedSpan(a, t0);
    if (!x) return 0;
    const s = x[0] > from ? x[0] : from;
    const e = x[1] < endEx ? x[1] : endEx;
    return Math.max(0, diff(s, e));
  };
  const occRows = db.rooms.map(r => {
    const stays = db.allocs.filter(a => a.room === r.id);
    const bn = stays.reduce((s, a) => s + bedNights(a), 0);
    const now = r.guests ?? stays.filter(a => a.status === 'Checked In').length;
    const cap = r.beds * days;
    return { id: r.id, name: r.name, status: r.status, beds: +r.beds, now, bn, cap, rate: cap ? bn / cap : 0 };
  });
  const tot = occRows.reduce((s, r) => ({ beds: s.beds + r.beds, now: s.now + r.now, bn: s.bn + r.bn, cap: s.cap + r.cap }), { beds: 0, now: 0, bn: 0, cap: 0 });
  const totRow = { id: 'total', name: 'All rooms', status: '', ...tot, rate: tot.cap ? tot.bn / tot.cap : 0, total: true };

  // ---------- Visitors: arrivals in the period ----------
  const arrivals = db.allocs
    .filter(a => a.status !== 'Cancelled' && a.status !== 'No-show' && inRange(a.in, from, to))
    .sort((a, b) => a.in.localeCompare(b.in));
  const country = a => (tenant(a.tid).country || '').trim() || 'Unknown';
  const byCountry = countBy(arrivals, country);
  const unique = new Set(arrivals.map(a => a.tid || a.tenant)).size;
  const avgN = arrivals.length ? arrivals.reduce((s, a) => s + nights(a.in, a.out), 0) / arrivals.length : 0;
  const inHouse = db.allocs.filter(a => a.status === 'Checked In').length;
  const byDay = days <= 31;
  const buckets = byDay
    ? Array.from({ length: days }, (_, i) => addDays(from, i))
    : monthsBetween(from, to);
  const arrivalSeries = buckets.map(k => ({
    l: byDay ? fmtD(k).replace(/, \d{4}$/, '') : monthLabel(k),
    n: arrivals.filter(a => (byDay ? a.in === k : a.in.slice(0, 7) === k)).length,
  }));
  const maxArr = Math.max(1, ...arrivalSeries.map(x => x.n));

  // ---------- Front desk: bookings, inquiries, check-ins/outs, charge requests, repairs — and who did them ----------
  // Reservations have no "sent on" date, so they count by the stay's start date; the rest count by when they happened.
  const fromInq = new Set(db.inq.map(q => q.res).filter(Boolean));
  const resP = db.res.filter(r => inP(r.date));
  const source = r => (fromInq.has(r.ref) ? 'From an inquiry' : r.src === 'walkin' ? 'Walk-in at the desk' : 'Online (guest page)');
  const resOf = s => resP.filter(r => r.status === s).length;
  const inqP = db.inq.filter(q => inP(q.date));
  const inqAns = inqP.filter(q => q.ans_by && !q.spam);
  const inqSpam = inqP.filter(q => q.spam).length;
  const inqWait = inqP.filter(q => !q.ans_by && !q.spam).length;
  const inqQuick = inqAns.filter(q => dayOf(q.ans_at) && dayOf(q.ans_at) <= addDays(q.date, 1)).length;
  const cins = db.allocs.filter(a => inP(dayOf(a.cin_at)));
  const couts = db.allocs.filter(a => inP(dayOf(a.cout_at)));
  const creqP = db.creq.filter(r => inP(r.date));
  const maintP = db.maint.filter(m => inP(m.date));
  const fixed = db.maint.filter(m => m.status === 'Resolved' && inP(dayOf(m.resolved_at)));
  const paidP = adm ? db.bills.filter(b => b.status === 'Paid' && inP(b.paid_at)) : [];

  // One row per staff member with a count for each kind of work.
  const STAFF_COLS = [
    ['cin', 'Check-ins'], ['cout', 'Check-outs'], ['inq', 'Inquiries answered'], ['walk', 'Walk-ins sent'],
    ['dec', 'Bookings decided'], ['creq', 'Charges asked'], ['cdec', 'Charges decided'], ['fix', 'Repairs fixed'],
    ...(adm ? [['pay', 'Payments received']] : []),
  ];
  const staffMap = {};
  const bump = (name, k, by = 1) => {
    const n = String(name || '').trim();
    if (!n) return;
    staffMap[n] = staffMap[n] || { id: n, name: n, amt: 0 };
    staffMap[n][k] = (staffMap[n][k] || 0) + by;
  };
  cins.forEach(a => bump(a.cin_by, 'cin'));
  couts.forEach(a => bump(a.cout_by, 'cout'));
  db.inq.filter(q => q.ans_by && !q.spam && inP(dayOf(q.ans_at))).forEach(q => bump(q.ans_by, 'inq'));
  resP.filter(r => r.src === 'walkin').forEach(r => bump(r.by, 'walk'));
  resP.filter(r => r.status !== 'Pending').forEach(r => bump(r.decided_by, 'dec'));
  creqP.forEach(r => { bump(r.by, 'creq'); if (r.status !== 'Pending') bump(r.decided_by, 'cdec'); });
  fixed.forEach(m => bump(m.resolved_by, 'fix'));
  paidP.forEach(b => { bump(b.recv_by, 'pay'); if (staffMap[String(b.recv_by || '').trim()]) staffMap[String(b.recv_by).trim()].amt += Number(b.amt || 0); });
  const staffRows = Object.values(staffMap).sort((a, b) => a.name.localeCompare(b.name));
  const staffTot = STAFF_COLS.reduce((s, [k]) => ({ ...s, [k]: staffRows.reduce((n, r) => n + (r[k] || 0), 0) }), { id: 'total', name: 'Everyone', total: true });
  staffTot.amt = staffRows.reduce((n, r) => n + r.amt, 0);
  const staffCols = STAFF_COLS.filter(([k]) => staffTot[k] > 0); // hide work nobody did in this period

  // ---------- Financial (admin only; employees see bills only in Billing & Payments) ----------
  const bills = adm ? db.bills : [];
  const paid = bills.filter(b => b.status === 'Paid' && inRange(b.paid_at || '', from, to))
    .sort((a, b) => String(a.paid_at).localeCompare(String(b.paid_at)));
  const sum = l => l.reduce((s, b) => s + Number(b.amt || 0), 0);
  const collected = sum(paid);
  const outstanding = sum(bills.filter(b => b.status === 'Unpaid'));
  const billed = sum(bills.filter(b => inRange(b.date || '', from, to)));
  const billRoom = b => {
    const a = b.alloc && db.allocs.find(x => x.id === b.alloc);
    const r = a ? a.room : b.room;
    return r ? roomName(db, r) : 'Other charges';
  };
  const group = (list, key) => Object.entries(list.reduce((m, b) => ({ ...m, [key(b)]: (m[key(b)] || 0) + Number(b.amt || 0) }), {}))
    .sort((a, b) => b[1] - a[1]);
  const byMethod = group(paid, b => b.method || 'Unspecified');
  const byRoom = group(paid, billRoom);
  const months = monthsBetween(from, to).map(m => ({ m, v: sum(paid.filter(b => String(b.paid_at).slice(0, 7) === m)) }));
  const bars = list => {
    const mx = Math.max(1, ...list.map(x => x[1]));
    return list.map(([l, v]) => ({ l, p: v / mx * 100, t: short(v) }));
  };

  // ---------- Excel of the open report (same numbers as on screen), set up like the printout ----------
  const xlsx = () => {
    let doc;
    if (t === 'Occupancy') {
      doc = {
        stats: [['Occupancy rate', pct(totRow.rate)], ['Bed-nights occupied', totRow.bn], ['Bed-nights available', totRow.cap], ['Guests in now', totRow.now]],
        cols: [{ h: 'Room', w: 24 }, { h: 'Status', w: 13 }, { h: 'Beds', w: 8, t: 'num' }, { h: 'Guests in now', w: 12, t: 'num' },
          { h: 'Bed-nights occupied', w: 14, t: 'num' }, { h: 'Bed-nights available', w: 14, t: 'num' }, { h: 'Occupancy rate', w: 12 }],
        rows: occRows.map(r => [r.name, r.status, r.beds, r.now, r.bn, r.cap, pct(r.rate)]),
        total: [['All rooms', '', totRow.beds, totRow.now, totRow.bn, totRow.cap, pct(totRow.rate)]],
      };
    } else if (t === 'Visitors') {
      doc = {
        stats: [['Arrivals', arrivals.length], ['Nights', arrivals.reduce((n, a) => n + nights(a.in, a.out), 0)]],
        cols: [{ h: 'Visitor', w: 22 }, { h: 'Country', w: 14 }, { h: 'Room', w: 20 }, { h: 'Unit', w: 10 }, { h: 'Arrival', w: 13 },
          { h: 'Departure', w: 13 }, { h: 'Nights', w: 8, t: 'num' }, { h: 'Status', w: 13 }],
        rows: arrivals.map(a => [a.tenant, country(a), roomName(db, a.room), unitOf(db, a.room, a.bed), fmtD(a.in), fmtD(a.out), nights(a.in, a.out), a.status]),
      };
    } else if (t === 'Front desk') {
      const cols = [{ h: 'Staff member', w: 22 }, ...staffCols.map(([, h]) => ({ h, w: 13, t: 'num' })), ...(adm && staffTot.pay ? [{ h: 'Amount received', w: 15, t: 'money' }] : [])];
      const line = r => [r.name, ...staffCols.map(([k]) => r[k] || 0), ...(adm && staffTot.pay ? [r.amt] : [])];
      doc = {
        stats: [['Reservations & walk-ins', resP.length], ['Guest inquiries', inqP.length], ['Check-ins', cins.length], ['Check-outs', couts.length], ['Repairs fixed', fixed.length]],
        cols, rows: staffRows.map(line), total: staffRows.length ? [line(staffTot)] : undefined,
      };
    } else {
      doc = {
        stats: [['Collected', collected, 'money'], ['Billed in period', billed, 'money'], ['Outstanding now', outstanding, 'money'], ['Payments', paid.length]],
        cols: [{ h: 'Paid on', w: 13 }, { h: 'Tenant', w: 20 }, { h: 'Description', w: 36 }, { h: 'Room', w: 18 }, { h: 'Method', w: 9 },
          { h: 'Reference no.', w: 15 }, { h: 'Received by', w: 16 }, { h: 'Amount', w: 14, t: 'money' }],
        rows: paid.map(b => [fmtD(b.paid_at), b.tenant, b.desc, billRoom(b), b.method, b.refno, b.recv_by, Number(b.amt)]),
        total: [['', '', 'Total collected', '', '', '', '', collected]],
      };
    }
    c.say(exportXLSX(c, t + ' report', { sheet: t, lines: ['Period: ' + periodText], ...doc }));
  };

  const [printIt, printNode] = usePrint(c, t + ' report');

  // Table card with a row count; long tables are split into pages (printouts list every row).
  const TableCard = ({ title, n, children }) => html`<div className="card rp-table">
    <div className="ch"><h2>${title}${n ? html` <span className="rp-n">${n}</span>` : ''}</h2></div>
    ${children}
  </div>`;
  const reset = t + '|' + from + '|' + to;
  const ChartCard = ({ title, note, children }) => html`<div className="card rp-chart"><h2>${title}</h2>${note && html`<p className="hint rp-note">${note}</p>`}${children}</div>`;
  const none = text => html`<p className="hint">${text}</p>`;

  return html`<${Page} title="Reports">
    <div className="print-only" style=${{ marginBottom: 12 }}>
      <b>${t} report</b> · ${periodText}
    </div>

    <div className="card rp-bar noprint">
      <div className="rp-row">
        <div className="tabs rp-seg" role="group" aria-label="Report type">
          ${tabs.map(x => html`<button key=${x} aria-pressed=${t === x} onClick=${() => pickTab(x)}>${x}</button>`)}
        </div>
        <div className="tabs rp-seg" role="group" aria-label="Report period">
          ${PERIODS.map(([k, l]) => html`<button key=${k} aria-pressed=${pk === k} onClick=${() => setPk(k)}>${l}</button>`)}
        </div>
        <div className="rp-out">
          <${Btn} c="ghost" onClick=${printIt}><${Ic} n="print" s=${15}/> Print<//>
          <${Btn} c="ghost" onClick=${xlsx}><${Ic} n="download" s=${15}/> Excel<//>
        </div>
      </div>
      <div className="rp-row rp-sub">
        ${pk === 'custom' && html`<span className="rp-dates">
          <label>From <input type="date" value=${cf} max=${ct} onChange=${e => setCf(e.target.value || cf)}/></label>
          <label>To <input type="date" value=${ct} min=${cf} onChange=${e => setCt(e.target.value || ct)}/></label>
        </span>`}
        <span className="hint">Showing <b>${periodText}</b> · ${days} day${days > 1 ? 's' : ''}${!adm ? ' · money reports stay with the admin' : ''}</span>
      </div>
    </div>

    ${t === 'Occupancy' && html`<section>
      <div className="grid stats rp-stats">
        <${Stat} l="Occupancy rate" v=${pct(totRow.rate)}><div className="bar"><i style=${{ width: Math.min(100, totRow.rate * 100) + '%' }}/></div><//>
        <${Stat} l="Guests in now" v=${tot.now + ' / ' + tot.beds}/>
        <${Stat} l="Bed-nights occupied" v=${tot.bn}/>
        <${Stat} l="Bed-nights available" v=${tot.cap}/>
      </div>
      <div className="rp-charts">
        <${ChartCard} title="Occupancy rate by room" note=${'Bed-nights used ÷ (beds × ' + days + ' day' + (days > 1 ? 's' : '') + ').'}>
          <${Bars} items=${occRows.map(r => ({ l: r.name, p: r.rate * 100, t: Math.round(r.rate * 100) + '%' }))}/>
        <//>
        <${ChartCard} title="Guests in now by room" note="Beds taken right now.">
          <${Bars} items=${occRows.map(r => ({ l: r.name, p: r.beds ? r.now / r.beds * 100 : 0, t: r.now + ' / ' + r.beds }))}/>
        <//>
      </div>
      <${TableCard} title="Rooms" n=${occRows.length}>
        <${Tbl} rows=${occRows} foot=${[totRow]} reset=${reset} empty="No rooms." cols=${[
          ['Room', r => (r.total ? html`<b>${r.name}</b>` : r.name)],
          ['Status', r => (r.status ? html`<${Badge} t=${r.status}/>` : '')],
          ['Beds', r => html`<span className="mono">${r.beds}</span>`],
          ['Guests in now', r => html`<span className="mono">${r.now} / ${r.beds}</span>`],
          ['Bed-nights', r => html`<span className="mono">${r.bn} / ${r.cap}</span>`],
          ['Rate', r => html`<b className="mono">${pct(r.rate)}</b>`],
        ]}/>
      <//>
    </section>`}

    ${t === 'Visitors' && html`<section>
      <div className="grid stats rp-stats">
        <${Stat} l="Arrivals" v=${arrivals.length}/>
        <${Stat} l="Unique guests" v=${unique}/>
        <${Stat} l="Average stay" v=${avgN.toFixed(1) + ' nights'}/>
        <${Stat} l="Guests in now" v=${inHouse}/>
      </div>
      <div className="rp-charts">
        <${ChartCard} title=${'Arrivals by ' + (byDay ? 'day' : 'month')}>
          ${arrivals.length ? html`<div className="rp-scroll"><${Bars} items=${arrivalSeries.map(x => ({ l: x.l, p: x.n / maxArr * 100, t: x.n }))}/></div>` : none('No arrivals in this period.')}
        <//>
        <${ChartCard} title="Arrivals by country">
          ${byCountry.length ? html`<${Bars} items=${byCountry.map(([l, n]) => ({ l, p: n / arrivals.length * 100, t: n }))}/>` : none('No arrivals in this period.')}
        <//>
      </div>
      <${TableCard} title="Visitor list" n=${arrivals.length}>
        <${Tbl} rows=${arrivals} reset=${reset} empty="No arrivals in this period." cols=${[
          ['Visitor', a => html`<b>${a.tenant}</b>`],
          ['Country', country],
          ['Unit', a => unitPlace(db, a.room, a.bed)],
          ['Arrival', a => fmtD(a.in)],
          ['Departure', a => fmtD(a.out)],
          ['Nights', a => nights(a.in, a.out)],
          ['Status', a => html`<${Badge} t=${a.status}/>`],
        ]}/>
      <//>
    </section>`}

    ${t === 'Front desk' && html`<section>
      <div className="grid stats rp-stats">
        <${Stat} l="Reservations & walk-ins" v=${resP.length}>
          <div className="hint">${resOf('Approved')} approved · ${resOf('Declined')} declined · ${resOf('Pending')} waiting</div><//>
        <${Stat} l="Guest inquiries" v=${inqP.length}>
          <div className="hint">${inqAns.length} answered${inqAns.length ? ' (' + Math.round(inqQuick / inqAns.length * 100) + '% by the next day)' : ''} · ${inqWait} waiting · ${inqSpam} spam</div><//>
        <${Stat} l="Check-ins / check-outs" v=${cins.length + ' / ' + couts.length}/>
        <${Stat} l="Repairs fixed" v=${fixed.length}>
          <div className="hint">${maintP.length} reported · ${creqP.length} charge request${creqP.length === 1 ? '' : 's'}</div><//>
      </div>
      <div className="rp-charts">
        <${ChartCard} title="Where bookings came from" note="Reservations and walk-in requests for stays starting in this period.">
          ${resP.length ? html`<${Bars} items=${countBars(countBy(resP, source))}/>` : none('No bookings in this period.')}
        <//>
        <${ChartCard} title="Booking results">
          ${resP.length ? html`<${Bars} items=${countBars([['Approved', resOf('Approved')], ['Declined', resOf('Declined')], ['Waiting', resOf('Pending')]])}/>` : none('No bookings in this period.')}
        <//>
        <${ChartCard} title="What guests asked about" note="Guest inquiries by topic (spam left out).">
          ${inqP.length - inqSpam ? html`<${Bars} items=${countBars(countBy(inqP.filter(q => !q.spam), q => q.topic || 'No topic'))}/>` : none('No inquiries in this period.')}
        <//>
      </div>
      <${TableCard} title="Work by staff member" n=${staffRows.length}>
        <p className="hint rp-note">Counted on the day it was done. Only kinds of work that happened in this period are shown.</p>
        <${Tbl} rows=${staffRows} foot=${staffRows.length ? [staffTot] : []} reset=${reset} empty="No front desk work recorded in this period." cols=${[
          ['Staff member', r => (r.total ? html`<b>${r.name}</b>` : r.name)],
          ...staffCols.map(([k, h]) => [h, r => html`<span className=${'mono' + (r[k] ? '' : ' rp-zero')}>${r[k] || 0}</span>`]),
          ...(adm && staffTot.pay ? [['Amount received', r => html`<b className="mono">${money(r.amt)}</b>`]] : []),
        ]}/>
      <//>
    </section>`}

    ${t === 'Financial' && adm && html`<section>
      <div className="grid stats rp-stats">
        <${Stat} l="Collected" v=${money(collected)}/>
        <${Stat} l="Outstanding now" v=${money(outstanding)}/>
        <${Stat} l="Billed in period" v=${money(billed)}/>
        <${Stat} l="Payments" v=${paid.length}/>
      </div>
      <div className="rp-charts">
        <${ChartCard} title="Collected by method">
          ${byMethod.length ? html`<${Bars} items=${bars(byMethod)}/>` : none('No payments in this period.')}
        <//>
        <${ChartCard} title="Collected by room">
          ${byRoom.length ? html`<${Bars} items=${bars(byRoom)}/>` : none('No payments in this period.')}
        <//>
        <${ChartCard} title="Collected per month">
          <${Bars} items=${bars(months.map(x => [monthLabel(x.m), x.v]))}/>
        <//>
      </div>
      <${TableCard} title="Payments received" n=${paid.length}>
        <${Tbl} rows=${paid} reset=${reset} empty="No payments in this period." cols=${[
          ['Paid on', b => fmtD(b.paid_at)],
          ['Tenant', b => b.tenant],
          ['Description', b => b.desc],
          ['Room', billRoom],
          ['Method', b => (b.method ? html`<${Badge} t=${b.method}/>` : '–')],
          ['Ref no.', b => html`<span className="mono">${b.refno || '–'}</span>`],
          ['Received by', b => b.recv_by || '–'],
          ['Amount', b => html`<b className="mono">${money(b.amt)}</b>`],
        ]}/>
      <//>
    </section>`}
    ${printNode}
  <//>`;
}
