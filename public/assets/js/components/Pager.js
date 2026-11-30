// Pagination for long lists: "Showing 11–20 of 87", ‹ 1 2 3 … 9 ›, and a rows-per-page picker.
// usePage(total, {sizes, reset}) → {start, end, on(i), node}
//  - Every row stays rendered; rows outside the page get the class "pg-off" (hidden on screen,
//    printed anyway), so printouts still list everything. Excel exports use their own full lists.
//  - reset: any value; when it changes (e.g. a filter or search), the list goes back to page 1.
//  - The rows-per-page choice is remembered in this browser.
import { html, useState, useEffect } from '../lib/react.js';
import { Ic } from './Icon.js';

const store = sizes => 'tuluyan.per.' + sizes.join('-');
const readPer = sizes => {
  try { const v = Number(localStorage.getItem(store(sizes))); return sizes.includes(v) ? v : sizes[0]; } catch { return sizes[0]; }
};

// 1 … 4 [5] 6 … 12
const pageList = (p, pages) => {
  const want = new Set([1, pages, p - 1, p, p + 1].filter(x => x >= 1 && x <= pages));
  const out = [];
  [...want].sort((a, b) => a - b).forEach((x, i, arr) => { if (i && x - arr[i - 1] > 1) out.push('…' + x); out.push(x); });
  return out;
};

export function Pager({ p, pages, per, sizes, total, start, end, go, setPer, label = 'rows' }) {
  return html`<nav className="pager noprint" aria-label="Pages">
    <span className="pg-info">Showing <b>${start + 1}–${end}</b> of <b>${total}</b></span>
    ${pages > 1 && html`<span className="pg-btns">
      <button type="button" className="pg-b" disabled=${p <= 1} onClick=${() => go(p - 1)} aria-label="Previous page"><${Ic} n="arrow" s=${14}/></button>
      ${pageList(p, pages).map(x => (typeof x === 'string'
        ? html`<span key=${x} className="pg-gap" aria-hidden="true">…</span>`
        : html`<button type="button" key=${x} className="pg-b" aria-current=${x === p ? 'page' : undefined}
            aria-label=${'Page ' + x} onClick=${() => go(x)}>${x}</button>`))}
      <button type="button" className="pg-b" disabled=${p >= pages} onClick=${() => go(p + 1)} aria-label="Next page"><${Ic} n="arrow" s=${14}/></button>
    </span>`}
    <label className="pg-per">${label === 'rows' ? 'Rows' : 'Per page'}
      <select value=${per} onChange=${e => setPer(Number(e.target.value))}>
        ${sizes.map(s => html`<option key=${s} value=${s}>${s}</option>`)}
      </select>
    </label>
  </nav>`;
}

export function usePage(total, { sizes = [10, 25, 50], reset = '', label } = {}) {
  const [per, setPerS] = useState(() => readPer(sizes));
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [reset]);
  const pages = Math.max(1, Math.ceil(total / per));
  const p = Math.min(page, pages);
  const start = (p - 1) * per;
  const end = Math.min(total, start + per);
  const setPer = v => {
    setPerS(v);
    setPage(1);
    try { localStorage.setItem(store(sizes), String(v)); } catch { /* private window: not remembered */ }
  };
  const node = total > sizes[0]
    ? html`<${Pager} p=${p} pages=${pages} per=${per} sizes=${sizes} total=${total} start=${start} end=${end} go=${setPage} setPer=${setPer} label=${label}/>`
    : null;
  return { start, end, on: i => i >= start && i < end, node };
}
