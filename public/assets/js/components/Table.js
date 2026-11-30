// Data table with an empty-state row and pagination for long lists.
import { html, kids } from '../lib/react.js';
import { usePage } from './Pager.js';

// cols: [[header, row => cell], ...]
// foot: rows always shown under the page (e.g. a total row). reset: change it (a filter/search value) to go back to page 1.
// sizes: rows-per-page choices (first = default); paged={false} turns pagination off.
export const Tbl = ({ cols, rows, empty = 'Nothing here yet.', foot = [], reset, sizes, paged = true }) => {
  const pg = usePage(paged ? rows.length : 0, { sizes, reset });
  const line = (r, i, off) => html`<tr key=${r.id || r.ref || i} className=${off ? 'pg-off' : undefined}>${cols.map(c => html`<td key=${c[0]}>${kids(c[1](r))}</td>`)}</tr>`;
  return html`<div className="tw"><table>
    <thead><tr>${cols.map(c => html`<th key=${c[0]}>${c[0]}</th>`)}</tr></thead>
    <tbody>${rows.length
      ? [...rows.map((r, i) => line(r, i, paged && pg.node && !pg.on(i))), ...foot.map((r, i) => line(r, 'f' + i, false))]
      : html`<tr><td colSpan=${cols.length} className="empty">${empty}</td></tr>`}</tbody>
  </table></div>${pg.node}`;
};
