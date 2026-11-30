// Printing staff documents (reports, logs, receipts) on a real paper size.
// printDoc() sets the page size and margins, adds "Name · Title" and "Page X of Y" at the bottom of every page,
// names the PDF after the document, then opens the browser's print window.

// [key, name, size label, CSS size]. Short bond = Letter, Long bond = 8.5 × 13 in (common in the Philippines).
export const PAPERS = [
  ['a4', 'A4', '210 × 297 mm', '210mm 297mm'],
  ['short', 'Short bond (Letter)', '8.5 × 11 in', '8.5in 11in'],
  ['long', 'Long bond', '8.5 × 13 in', '8.5in 13in'],
  ['legal', 'Legal', '8.5 × 14 in', '8.5in 14in'],
  ['half', 'Half short bond', '5.5 × 8.5 in', '5.5in 8.5in'],
];

const KEY = 'ti-print';
const DEFAULTS = { paper: 'a4', orient: 'portrait', receipt: 'half' };

export const printPrefs = () => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
};

export const savePrintPrefs = p => {
  try { localStorage.setItem(KEY, JSON.stringify({ ...printPrefs(), ...p })); } catch {}
};

// A CSS string literal for the page footer.
const cssText = s => '"' + String(s).replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ') + '"';

/**
 * paper: a PAPERS key · orient: 'portrait' | 'landscape' · footer: text at the bottom left of every page
 * file: the suggested PDF file name (the browser uses the document title).
 */
export function printDoc({ paper = 'a4', orient = 'portrait', footer = '', file = '', small = false }) {
  const p = PAPERS.find(x => x[0] === paper) || PAPERS[0];
  let el = document.getElementById('print-page');
  if (!el) {
    el = document.createElement('style');
    el.id = 'print-page';
    document.head.appendChild(el);
  }
  const box = 'font: 8pt system-ui, sans-serif; color: #555';
  // An exact size cannot be combined with portrait/landscape in CSS, so landscape swaps width and height.
  const [w, h] = p[3].split(' ');
  el.textContent = '@page { size: ' + (orient === 'landscape' ? h + ' ' + w : w + ' ' + h) + '; margin: ' + (small ? '10mm 9mm 13mm' : '16mm 14mm 18mm') + ';'
    + ' @bottom-left { content: ' + cssText(footer) + '; ' + box + ' }'
    + ' @bottom-right { content: "Page " counter(page) " of " counter(pages); ' + box + ' } }';
  const html = document.documentElement;
  html.dataset.paper = paper;
  html.dataset.orient = orient;

  const title = document.title;
  if (file) document.title = file;
  const done = () => {
    document.title = title;
    removeEventListener('afterprint', done);
  };
  addEventListener('afterprint', done);
  // Give the page a moment to close any dialog before printing.
  setTimeout(() => window.print(), 150);
}
