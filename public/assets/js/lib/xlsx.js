// Excel (.xlsx) export for staff documents, made in the browser with no library: a few XML files in a zip.
// The sheet looks like the printout: letterhead, title, who exported it and when, summary numbers, the table
// (blue headings repeated on every printed page, filters, frozen headings, real numbers and peso amounts),
// signature lines, and the page set up for the chosen paper with "Page X of Y" in the footer.
import { saveBlob } from './files.js';
import { PAPERS, printPrefs } from './print.js';
import { today } from './format.js';

// Excel's paper size numbers for our papers.
const PAPER_NO = { a4: 9, short: 1, long: 14, legal: 5, half: 6 };

// ---------------------------------------------------------------- zip (stored, no compression)
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = b => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const dir = [];
  let off = 0;
  for (const [name, text] of files) {
    const nb = enc.encode(name);
    const data = enc.encode(text);
    const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), nb, data);
    const d = new DataView(new ArrayBuffer(46));
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x0800, true);
    d.setUint16(10, 0, true); d.setUint16(12, 0, true); d.setUint16(14, 0x21, true); d.setUint32(16, crc, true);
    d.setUint32(20, data.length, true); d.setUint32(24, data.length, true); d.setUint16(28, nb.length, true);
    d.setUint32(42, off, true);
    dir.push(new Uint8Array(d.buffer), nb);
    off += 30 + nb.length + data.length;
  }
  const size = dir.reduce((n, p) => n + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------------------------------------------------------------- sheet helpers
const esc = s => String(s)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = i => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const ref = (c, r) => colName(c) + r;

// Style numbers (cellXfs order in styles.xml below).
const S = {
  hotel: 1, contact: 2, title: 3, meta: 4, head: 5, text: 6, textZ: 7, money: 8, moneyZ: 9, num: 10, numZ: 11,
  statL: 12, statV: 13, signLine: 14, signCap: 15, totText: 16, totMoney: 17, totNum: 18, statMoney: 19, signName: 20,
};

const styles = cur => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;${esc(cur)}&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0"/></numFmts>
<fonts count="9">
<font><sz val="10"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="16"/><color rgb="FF1D4ED8"/><name val="Calibri"/><family val="2"/></font>
<font><sz val="9"/><color rgb="FF555555"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="13"/><name val="Calibri"/><family val="2"/></font>
<font><i/><sz val="9"/><color rgb="FF555555"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="8"/><color rgb="FF555555"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="12"/><name val="Calibri"/><family val="2"/></font>
<font><b/><sz val="10"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF4F6FB"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE8EFFE"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="5">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFD0D7E2"/></left><right style="thin"><color rgb="FFD0D7E2"/></right><top style="thin"><color rgb="FFD0D7E2"/></top><bottom style="thin"><color rgb="FFD0D7E2"/></bottom><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>
<border><left/><right/><top/><bottom style="medium"><color rgb="FF1D4ED8"/></bottom><diagonal/></border>
<border><left style="thin"><color rgb="FFD0D7E2"/></left><right style="thin"><color rgb="FFD0D7E2"/></right><top style="medium"><color rgb="FF1D4ED8"/></top><bottom style="thin"><color rgb="FFD0D7E2"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="21">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="5" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="165" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="6" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="7" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="8" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="8" fillId="4" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="8" fillId="4" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="165" fontId="8" fillId="4" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="8" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/**
 * Downloads a styled .xlsx.
 * doc = {
 *   file, sheet: 'Activity Logs', hotel, contact, title, lines: ['Period: …'], by: 'Admin Amy (Administrator)', cur: '₱',
 *   stats: [[label, value, 'money'?]], cols: [{ h, w, t: 'text'|'money'|'num' }], rows: [[…]], total: [[…]] (optional),
 *   paper: 'a4', orient: 'portrait'
 * }
 */
export function downloadXLSX(doc) {
  const cols = doc.cols;
  // At least 3 columns wide so the letterhead merges and the three signature slots always fit.
  const n = Math.max(cols.length, 3);
  const last = colName(n - 1);
  const rowsXml = [];
  const merges = [];
  let r = 0;

  const cellXml = (c, row, v, s, kind) => {
    const a = ref(c, row);
    if (v === null || v === undefined || v === '') return `<c r="${a}" s="${s}"/>`;
    if ((kind === 'money' || kind === 'num') && Number.isFinite(Number(v))) return `<c r="${a}" s="${s}"><v>${Number(v)}</v></c>`;
    // Excel holds at most 32,767 characters per cell; U+FFFE/U+FFFF are not allowed in XML.
    const text = String(v).replace(/[\uFFFE\uFFFF]/g, '').slice(0, 32767);
    return `<c r="${a}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
  };
  // A line of text across the whole width.
  const line = (text, s, ht) => {
    r++;
    rowsXml.push(`<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cellXml(0, r, text, s)}${Array.from({ length: n - 1 }, (_, i) => `<c r="${ref(i + 1, r)}" s="${s}"/>`).join('')}</row>`);
    merges.push(`A${r}:${last}${r}`);
  };

  // Letterhead
  line(doc.hotel, S.hotel, 22);
  if (doc.contact) line(doc.contact, S.contact);
  line(doc.title, S.title, 20);
  for (const l of doc.lines || []) line(l, S.meta);
  line('Exported ' + new Date().toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) + (doc.by ? ' by ' + doc.by : ''), S.meta);
  r++;
  rowsXml.push(`<row r="${r}"/>`);

  // Summary numbers: labels on one row, values under them (two columns each when there is room).
  const stats = doc.stats || [];
  if (stats.length) {
    const span = n >= stats.length * 2 ? 2 : 1;
    const per = Math.max(1, Math.floor(n / span));
    for (let i = 0; i < stats.length; i += per) {
      const group = stats.slice(i, i + per);
      const lab = [];
      const val = [];
      group.forEach(([l, v, k], j) => {
        const c = j * span;
        lab.push(cellXml(c, r + 1, l, S.statL));
        val.push(cellXml(c, r + 2, v, k === 'money' ? S.statMoney : S.statV, k === 'money' ? 'money' : typeof v === 'number' ? 'num' : 'text'));
        if (span === 2) {
          lab.push(`<c r="${ref(c + 1, r + 1)}" s="${S.statL}"/>`);
          val.push(`<c r="${ref(c + 1, r + 2)}" s="${S.statV}"/>`);
          merges.push(`${ref(c, r + 1)}:${ref(c + 1, r + 1)}`, `${ref(c, r + 2)}:${ref(c + 1, r + 2)}`);
        }
      });
      rowsXml.push(`<row r="${r + 1}">${lab.join('')}</row>`, `<row r="${r + 2}" ht="20" customHeight="1">${val.join('')}</row>`);
      r += 2;
    }
    r++;
    rowsXml.push(`<row r="${r}"/>`);
  }

  // Table
  r++;
  const head = r;
  rowsXml.push(`<row r="${r}" ht="20" customHeight="1">${cols.map((c, i) => cellXml(i, r, c.h, S.head)).join('')}</row>`);
  const style = (t, z) => (t === 'money' ? (z ? S.moneyZ : S.money) : t === 'num' ? (z ? S.numZ : S.num) : (z ? S.textZ : S.text));
  doc.rows.forEach((row, k) => {
    r++;
    rowsXml.push(`<row r="${r}">${cols.map((c, i) => cellXml(i, r, row[i], style(c.t, k % 2 === 1), c.t)).join('')}</row>`);
  });
  if (!doc.rows.length) {
    r++;
    rowsXml.push(`<row r="${r}">${cellXml(0, r, 'No entries for this period.', S.text)}${Array.from({ length: n - 1 }, (_, i) => `<c r="${ref(i + 1, r)}" s="${S.text}"/>`).join('')}</row>`);
    merges.push(`A${r}:${last}${r}`);
  }
  const lastData = r;
  for (const t of doc.total || []) {
    r++;
    rowsXml.push(`<row r="${r}">${cols.map((c, i) => cellXml(i, r, t[i], c.t === 'money' ? S.totMoney : c.t === 'num' ? S.totNum : S.totText, c.t)).join('')}</row>`);
  }

  // Signature lines
  r += 2;
  rowsXml.push(`<row r="${r - 1}"/>`);
  const slots = [[doc.byName || '', 'Prepared by' + (doc.role ? ' · ' + doc.role : '')], ['', 'Checked / approved by'], ['', 'Date']];
  const w = Math.max(1, Math.floor(n / 3));
  const sl = [];
  const sc = [];
  slots.forEach(([name, cap], j) => {
    const c0 = j * w;
    const c1 = j === 2 ? n - 1 : c0 + w - 1;
    for (let c = c0; c <= c1; c++) {
      sl.push(cellXml(c, r, c === c0 ? name : '', S.signName));
      sc.push(cellXml(c, r + 1, c === c0 ? cap : '', S.signCap));
    }
    if (c1 > c0) merges.push(`${ref(c0, r)}:${ref(c1, r)}`, `${ref(c0, r + 1)}:${ref(c1, r + 1)}`);
  });
  rowsXml.push(`<row r="${r}" ht="28" customHeight="1">${sl.join('')}</row>`, `<row r="${r + 1}">${sc.join('')}</row>`);
  r++;

  const landscape = doc.orient === 'landscape';
  const footer = esc((doc.hotel + ' · ' + doc.title).replace(/&/g, '&&'));
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${last}${r}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${head + 1}" sqref="A${head + 1}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.w || 14}" customWidth="1"/>`).join('')}${cols.length < n ? `<col min="${cols.length + 1}" max="${n}" width="14" customWidth="1"/>` : ''}</cols>
<sheetData>${rowsXml.join('')}</sheetData>
${doc.rows.length ? `<autoFilter ref="A${head}:${colName(cols.length - 1)}${lastData}"/>` : ''}
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<printOptions horizontalCentered="1"/>
<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.7" header="0.3" footer="0.3"/>
<pageSetup paperSize="${PAPER_NO[doc.paper] || 9}" orientation="${landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddFooter>&amp;L&amp;8 ${footer}&amp;R&amp;8 Page &amp;P of &amp;N</oddFooter></headerFooter>
</worksheet>`;

  const sheetName = esc(String(doc.sheet || doc.title).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView/></bookViews>
<sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>
<definedNames>${doc.rows.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sheetName.replace(/'/g, "''")}'!$A$${head}:$${colName(cols.length - 1)}$${lastData}</definedName>` : ''}<definedName name="_xlnm.Print_Titles" localSheetId="0">'${sheetName.replace(/'/g, "''")}'!$${head}:$${head}</definedName></definedNames>
</workbook>`;

  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(doc.title)}</dc:title><dc:creator>${esc(doc.hotel)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>`],
    ['xl/workbook.xml', workbook],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles(doc.cur || '₱')],
    ['xl/worksheets/sheet1.xml', sheet],
  ];
  saveBlob(doc.file.endsWith('.xlsx') ? doc.file : doc.file + '.xlsx', zip(files));
}

export const paperName = k => (PAPERS.find(p => p[0] === k) || PAPERS[0])[1];

// Excel file for a staff page: fills in the hotel, contacts, who exported it and the paper chosen for printing.
// Returns a short message for the toast.
export const exportXLSX = (c, title, doc) => {
  const s = c.db.settings || {};
  const hotel = s.name || 'Tuluyan Inn';
  const role = c.user.role === 'admin' ? 'Administrator' : 'Employee';
  const { paper, orient } = printPrefs();
  downloadXLSX({
    hotel, title, contact: [s.phone, s.email].filter(Boolean).join(' · '), cur: s.cur || '₱',
    by: c.user.name + ' (' + role + ')', byName: c.user.name, role, paper, orient,
    file: hotel + ' - ' + title + ' - ' + today(),
    ...doc,
  });
  return 'Excel file saved · set up for ' + paperName(paper) + (orient === 'landscape' ? ', landscape' : '');
};
