// "Print" button for staff documents: asks for the paper size and orientation (remembered on this computer),
// shows the page shape, then prints with the letterhead, page numbers and signature lines.
import { html } from '../lib/react.js';
import { useModal } from './Form.js';
import { PAPERS, printPrefs, savePrintPrefs, printDoc } from '../lib/print.js';
import { today } from '../lib/format.js';

// Small picture of the sheet with the chosen size and orientation.
function Sheet({ paper, orient }) {
  const p = PAPERS.find(x => x[0] === paper) || PAPERS[0];
  const [w, h] = p[3].split(' ').map(parseFloat);
  const r = orient === 'landscape' ? h / w : w / h;
  return html`<div className="ps-prev" aria-hidden="true">
    <div className="ps-sheet" style=${{ aspectRatio: String(r), [r > 1 ? 'width' : 'height']: '120px' }}>
      <i className="ps-lh"/><i/><i/><i/><i/><i className="ps-short"/>
    </div>
    <span>${p[1]} · ${p[2]}${orient === 'landscape' ? ' · landscape' : ''}</span>
  </div>`;
}

// usePrint(c, 'Activity Logs') → [openSetup, node]
export function usePrint(c, title) {
  const [sm, node] = useModal();
  const name = (c.db.settings && c.db.settings.name) || 'Tuluyan Inn';
  const open = () => sm({
    title: 'Print ' + title,
    note: 'Choose the paper in your printer. Every page gets the document name and page number at the bottom.',
    fields: [
      { k: 'paper', l: 'Paper size', t: 'select', o: PAPERS.map(p => [p[0], p[1] + ' – ' + p[2]]) },
      { k: 'orient', l: 'Orientation', t: 'select', o: [['portrait', 'Portrait (tall)'], ['landscape', 'Landscape (wide)']] },
    ],
    init: (({ paper, orient }) => ({ paper, orient }))(printPrefs()),
    extra: v => html`<div><${Sheet} paper=${v.paper} orient=${v.orient}/>
      <p className="hint" style=${{ margin: '0 0 12px' }}>In the print window, pick the same paper size and turn off <b>Headers and footers</b> (under More settings) so the browser does not add its own date and web address.</p></div>`,
    cta: 'Print',
    onSave: v => {
      savePrintPrefs({ paper: v.paper, orient: v.orient });
      sm(null);
      printDoc({ paper: v.paper, orient: v.orient, footer: name + ' · ' + title, file: name + ' - ' + title + ' - ' + today() });
    },
  });
  return [open, node];
}
