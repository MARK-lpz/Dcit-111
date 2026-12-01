// Forms: one field, the modal Form (also a confirmation dialog), useModal and the in-card InlineForm.
import { html, useState, useEffect, useRef } from '../lib/react.js';

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */

// One form field. f = {k, l, t?, o?, opt?, min?, max?, step?, help?, dis?, ph?, auto?, side?, row?, rows?}
// t: text (default) | email | password | number | date | time | tel | select | textarea | checkbox | checks
// o: [[value, label], ...] or a function of the current values (for dependent selects).
// dis: boolean, or a function of the current values.
// Wide forms only: side 'L' | 'R' | 'B' puts the field in the left or right column, or across both below them;
// fields next to each other with the same row name sit side by side; rows sets a text box's height in lines.
function Field({ f, v, set }) {
  const dis = typeof f.dis === 'function' ? f.dis(v) : !!f.dis;
  const help = f.help && html`<span className="help">${f.help}</span>`;
  const val = v[f.k];

  // A group of tick boxes whose value is the list of ticked keys. o: [[key, label], ...]
  if (f.t === 'checks') {
    const cur = Array.isArray(val) ? val : [];
    return html`<fieldset className="checks"><legend>${f.l}</legend>
      <div className="checks-g">${(f.o || []).map(([k, l]) => html`<label key=${k} className="chk">
        <input type="checkbox" checked=${cur.includes(k)} onChange=${e => set(f.k, e.target.checked ? [...cur, k] : cur.filter(x => x !== k))}/>
        <span>${l}</span>
      </label>`)}</div>${help}
    </fieldset>`;
  }

  if (f.t === 'checkbox') {
    return html`<label className="chk">
      <input type="checkbox" checked=${!!val} disabled=${dis} onChange=${e => set(f.k, e.target.checked)}/>
      <span>${f.l}${help}</span>
    </label>`;
  }

  let input;
  if (f.t === 'select') {
    const o = typeof f.o === 'function' ? f.o(v) : f.o || [];
    input = html`<select required=${!f.opt} disabled=${dis} value=${val ?? ''} onChange=${e => set(f.k, e.target.value)}>
      <option value="">${f.ph || 'Select…'}</option>
      ${o.map(x => html`<option key=${x[0]} value=${x[0]}>${x[1]}</option>`)}
    </select>`;
  } else if (f.t === 'textarea') {
    input = html`<textarea required=${!f.opt} disabled=${dis} placeholder=${f.ph} rows=${f.rows} value=${val ?? ''}
      onChange=${e => set(f.k, e.target.value)}/>`;
  } else {
    input = html`<input type=${f.t || 'text'} required=${!f.opt} disabled=${dis} min=${f.min} max=${f.max} step=${f.step}
      placeholder=${f.ph} autoComplete=${f.auto} value=${val ?? ''} onChange=${e => set(f.k, e.target.value)}/>`;
  }
  return html`<label>${f.l}${input}${help}</label>`;
}

// Fields in order; neighbours with the same f.row are put side by side in one line.
function FieldList({ list, v, set }) {
  const groups = [];
  list.forEach(f => {
    const last = groups[groups.length - 1];
    if (f.row && last && last.row === f.row) last.fs.push(f);
    else groups.push({ row: f.row, fs: [f] });
  });
  return groups.map(g => (g.row
    ? html`<div key=${'row-' + g.fs[0].k} className="mf-row" style=${{ gridTemplateColumns: 'repeat(' + g.fs.length + ', minmax(0, 1fr))' }}>
        ${g.fs.map(f => html`<${Field} key=${f.k} f=${f} v=${v} set=${set}/>`)}
      </div>`
    : html`<${Field} key=${g.fs[0].k} f=${g.fs[0]} v=${v} set=${set}/>`));
}

// The fields of a wide form: two columns (fields with side L / R, under the titles in cols) and then the side B
// fields across both; or, when no field has a side, a two-column grid where text boxes and tick lists take a full line.
function WideFields({ fields, v, set, cols }) {
  if (fields.some(f => f.side)) {
    const of = s => fields.filter(f => (f.side || 'B') === s);
    return html`<div className="mf-cols">
        ${['L', 'R'].map((s, i) => html`<div key=${s} className="mf-col">
          ${cols && cols[i] && html`<p className="mf-sec">${cols[i]}</p>`}
          <${FieldList} list=${of(s)} v=${v} set=${set}/>
        </div>`)}
      </div>
      <${FieldList} list=${of('B')} v=${v} set=${set}/>`;
  }
  return html`<div className="mf-grid">
    ${fields.map(f => html`<div key=${f.k} className=${f.t === 'textarea' || f.t === 'checks' || f.t === 'checkbox' || f.full ? 'mf-full' : undefined}>
      <${Field} f=${f} v=${v} set=${set}/>
    </div>`)}
  </div>`;
}

// Runs onSave(v); while a returned promise is pending the submit button is disabled.
const useSubmit = onSave => {
  const [busy, setBusy] = useState(false);
  const submit = v => {
    const r = onSave(v);
    if (r && typeof r.then === 'function') {
      setBusy(true);
      return r.finally(() => setBusy(false));
    }
    return r;
  };
  return [busy, submit];
};

// Modal form. With fields=[] it doubles as a confirmation dialog.
// extra(v) (or children) is rendered above the buttons, e.g. for live totals.
// wide: true for a large two-column form (about 860px), 'md' for a medium one (about 680px). cols: titles of the two columns.
export function Form({ title, fields = [], init, onSave, onClose, cta = 'Save', note, extra, children, danger, cancel = 'Cancel', wide, cols }) {
  const [v, setV] = useState(init || {});
  const [busy, submit] = useSubmit(onSave);
  const box = useRef(null);
  const set = (k, x) => setV(o => ({ ...o, [k]: x }));

  useEffect(() => {
    const prev = document.activeElement;
    const k = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    // Focus the first field; a plain confirmation focuses the dialog itself so Enter does not confirm by accident.
    const first = box.current && box.current.querySelector('input:not([disabled]),select:not([disabled]),textarea:not([disabled])');
    if (first) first.focus();
    else if (box.current) box.current.focus();
    return () => {
      window.removeEventListener('keydown', k);
      if (prev && prev.focus && document.contains(prev)) prev.focus();
    };
  }, []);

  const red = danger || cta === 'Delete';
  return html`<div className="ov" onClick=${onClose}>
    <form ref=${box} className=${'modal' + (wide ? ' wide' + (wide === 'md' ? ' md' : '') : '')} role="dialog" aria-modal="true" aria-label=${title} tabIndex="-1"
      onClick=${e => e.stopPropagation()} onSubmit=${e => { e.preventDefault(); if (!busy) submit(v); }}>
      <h2>${title}</h2>
      ${note && html`<p className="note">${note}</p>`}
      ${wide ? html`<${WideFields} fields=${fields} v=${v} set=${set} cols=${cols}/>` : html`<${FieldList} list=${fields} v=${v} set=${set}/>`}
      ${extra && extra(v)}
      ${children}
      <div className="row end">
        <button type="button" className="btn ghost" onClick=${onClose}>${cancel}</button>
        ${cta !== null && html`<button className=${'btn' + (red ? ' red' : '')} disabled=${busy}>${busy ? 'Please wait…' : cta}</button>`}
      </div>
    </form>
  </div>`;
}

// const [sm, node] = useModal(); sm({title, fields, onSave, ...}) opens a Form, sm(null) closes it.
export const useModal = () => {
  const [m, setM] = useState(null);
  return [setM, m && html`<${Form} ...${m} onClose=${() => { if (m.onClose) m.onClose(); setM(null); }}/>`];
};

// A yes/no confirmation before a one-tap action: ask(sm, { title, note, cta, danger }, run).
// The button shows "Please wait…" while run() works; the dialog closes afterwards either way
// (run() shows its own success or error message).
export const ask = (sm, o, run) => {
  const tok = {}; // closes only this dialog, not one opened while run() was working
  sm({
    tok, title: o.title, note: o.note, cta: o.cta || 'Confirm', danger: o.danger, cancel: o.cancel || 'Cancel', extra: o.extra,
    onSave: async () => { try { await run(); } finally { sm(cur => (cur && cur.tok === tok ? null : cur)); } },
  });
};

// Form embedded in a card. If onSave returns (or resolves to) a truthy value the form is cleared.
export function InlineForm({ fields, onSave, cta, init, extra }) {
  const [v, setV] = useState(init || {});
  const [busy, submit] = useSubmit(onSave);
  const set = (k, x) => setV(o => ({ ...o, [k]: x }));
  const go = async e => {
    e.preventDefault();
    if (busy) return;
    const r = await submit(v);
    if (r) setV(init || {});
  };
  return html`<form onSubmit=${go}>
    ${fields.map(f => html`<${Field} key=${f.k} f=${f} v=${v} set=${set}/>`)}
    ${extra && extra(v)}
    <button className="btn" disabled=${busy}>${busy ? 'Please wait…' : cta}</button>
  </form>`;
}
