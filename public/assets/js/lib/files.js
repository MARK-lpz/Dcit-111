// File downloads made in the browser (CSV, JSON and the Excel files from lib/xlsx.js).

/* ------------------------------------------------------------------ */
/* Downloads                                                           */
/* ------------------------------------------------------------------ */

export const saveBlob = (filename, blob) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const downloadCSV = (filename, rows) => {
  const cell = v => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const text = rows.map(r => r.map(cell).join(',')).join('\r\n');
  // The BOM makes Excel read the file as UTF-8 (so the peso sign shows correctly).
  saveBlob(filename, new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
};

export const downloadJSON = (filename, obj) =>
  saveBlob(filename, new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' }));
