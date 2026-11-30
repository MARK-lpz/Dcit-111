// Formatting helpers with no UI: currency, ids, dates and times, money, small text checks.

/* ------------------------------------------------------------------ */
/* Currency, ids and dates                                             */
/* ------------------------------------------------------------------ */

let CUR = '₱';
export const cur = () => CUR;
export const setCur = c => { CUR = c || '₱'; };

export const uid = p => p + Math.random().toString(36).slice(2, 7).toUpperCase();

const pad = n => String(n).padStart(2, '0');

// Local calendar date as Y-m-d (not UTC, so "today" is right in the Philippines after midnight).
export const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

// Date n days from today, as Y-m-d.
export const dd = n => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const today = () => dd(0);

// Adds n days to a Y-m-d string.
export const addDays = (s, n) => {
  const d = new Date(s.slice(0, 10) + 'T00:00');
  d.setDate(d.getDate() + n);
  return ymd(d);
};

// Parses an ISO timestamp (with zone) or a server 'Y-m-d H:i' string into a Date.
export const parseT = t => {
  if (!t) return null;
  if (typeof t === 'number') return new Date(t);
  const s = String(t);
  const d = /([zZ]|[+-]\d\d:?\d\d)$/.test(s) ? new Date(s) : new Date(s.replace(' ', 'T'));
  return isNaN(d) ? null : d;
};

export const fmtD = s => {
  if (!s) return '–';
  const d = new Date(String(s).slice(0, 10) + 'T00:00');
  if (isNaN(d)) return String(s);
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
};

// Date and time, e.g. "Nov 26, 2026, 2:05 PM".
export const fmtDT = t => {
  const d = parseT(t);
  if (!d) return t ? String(t) : '–';
  return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

// '14:00' → '2:00 PM' (anything else is returned unchanged).
export const fmtTime = s => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
  if (!m) return String(s || '');
  const h = Number(m[1]);
  return ((h + 11) % 12 + 1) + ':' + m[2] + (h < 12 ? ' AM' : ' PM');
};

// '+63 2 8123 4567' → 'tel:+63281234567'
export const telHref = s => 'tel:' + String(s || '').replace(/[^+0-9]/g, '');

// "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", or the date.
export const relTime = t => {
  const d = parseT(t);
  if (!d) return '';
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' h ago';
  const days = Math.round(h / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return days + ' days ago';
  return fmtD(ymd(d));
};

export const money = v => CUR + Number(v || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const nights = (a, b) => {
  const n = Math.round((new Date(String(b).slice(0, 10)) - new Date(String(a).slice(0, 10))) / 864e5);
  return isNaN(n) ? 1 : Math.max(1, n);
};

export const opts = a => a.map(x => [x, x]);
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
export const pwOk = p => p.length >= 8 && /[a-z]/i.test(p) && /\d/.test(p);
// Staff usernames: 3–30 characters, lowercase letters, digits, dot, underscore or hyphen, starting with a letter or digit.
export const userOk = u => /^[a-z0-9][a-z0-9._-]{2,29}$/.test(u);
