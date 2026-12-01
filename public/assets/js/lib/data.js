// Data helpers for the loaded database: active stays, room/tenant names, free beds, bill amounts, date ranges.
import { ymd, addDays, nights, money, fmtD } from './format.js';

/* ------------------------------------------------------------------ */
/* Data helpers (same rules as the server)                             */
/* ------------------------------------------------------------------ */

export const activeStay = a => a.status === 'Reserved' || a.status === 'Checked In';

// The nights a stay really uses a bed, as [first night, day after the last night), or null.
// One rule for the dashboard chart and the Occupancy report, so both show the same numbers:
//   checked out → from the real check-in day to the real check-out day;
//   in house    → from the real check-in day, and at least through tonight (past the planned date if they stay on);
//   reserved    → only nights after tonight (a booking is a forecast; a no-show's missed nights never count);
//   cancelled   → no nights.
const day10 = x => String(x || '').slice(0, 10);
export const usedSpan = (a, t) => {
  let s = a.in;
  let e = a.out;
  if (a.status === 'Checked Out') { s = day10(a.cin_at) || a.in; e = day10(a.cout_at) || a.out; }
  else if (a.status === 'Checked In') { s = day10(a.cin_at) || a.in; if (e <= t) e = addDays(t, 1); }
  else if (a.status === 'Reserved') { if (s <= t) s = addDays(t, 1); }
  else return null;
  return s && e && e > s ? [s, e] : null;
};
// Beds in use on night d (d < tomorrow is actual; later nights are the forecast from bookings).
export const bedsUsedOn = (db, d, t) => db.allocs.filter(a => { const x = usedSpan(a, t); return x && x[0] <= d && d < x[1]; }).length;

export const roomName = (db, id) => (db.rooms.find(r => r.id === id) || {}).name || id;

// Unit codes (same rule as the server): each bed of a room is a unit named after the room's code
// (its own code, or the initials of its name) and its number: Deluxe Mixed Room, bed B → DMR-002.
export const roomCode = r => {
  const own = String((r && r.code) || '').trim().toUpperCase();
  if (own) return own;
  const words = String((r && r.name) || '').match(/[A-Za-z0-9]+/g) || [];
  const ini = words.map(w => (/^\d+$/.test(w) ? w : w[0].toUpperCase())).join('');
  return ini ? ini.slice(0, 6) : 'RM';
};
const unitOne = (r, letter) => roomCode(r) + '-' + String(String(letter).trim().toUpperCase().charCodeAt(0) - 64).padStart(3, '0');
// unitCode(room, 'B') → 'DMR-002'; 'A,B' → 'DMR-001, DMR-002'
export const unitCode = (r, bed) => String(bed || '').split(',').map(x => x.trim()).filter(Boolean).map(x => unitOne(r, x)).join(', ');
// unitOf(db, roomId, bed) → 'DMR-002' (or the room name when there is no bed)
export const unitOf = (db, roomId, bed) => {
  const r = db.rooms.find(x => x.id === roomId);
  if (!r) return roomId + (bed ? ' · ' + bed : '');
  return bed ? unitCode(r, bed) : r.name;
};
// 'DMR-002 · Deluxe Mixed Room' for lists that show both.
export const unitPlace = (db, roomId, bed) => (bed ? unitOf(db, roomId, bed) + ' · ' + roomName(db, roomId) : roomName(db, roomId));

export const tenantName = (db, tid) => (tid && ((db.tenants || []).find(t => t.id === tid) || {}).name) || '';

// ----- Double-booking rules (same as the server) -----
// A unit holds one stay per night. Two stays clash when they share a night: a.in < b.out && b.in < a.out
// (the check-out day is free for the next guest). Reserved and Checked In stays hold their unit; a guest still
// checked in after the planned check-out keeps it until checked out.
export const holdSpan = (a, t = ymd(new Date())) => {
  let s = a.in, e = a.out;
  if (a.status === 'Checked In') { if (e < t) e = addDays(t, 1); if (s > t) s = t; } // past check-out: still in tonight
  return [s, e];
};
export const holdsNights = (a, inD, outD) => {
  if (!activeStay(a)) return false;
  const [s, e] = holdSpan(a);
  return s < outD && inD < e;
};
const unitLetters = r => Array.from({ length: Math.min(26, Number((r && r.beds) || 0)) }, (_, i) => String.fromCharCode(65 + i));
// Unit letters of a room free on every night of [inD, outD).
export const freeUnitsFor = (db, r, inD, outD, skip = '') => {
  if (!r || !inD || !outD || outD <= inD) return [];
  const used = new Set(db.allocs.filter(a => a.room === r.id && a.id !== skip && holdsNights(a, inD, outD)).map(a => String(a.bed)));
  return unitLetters(r).filter(l => !used.has(l));
};
// An active stay of this tenant that shares a night with [inD, outD), or undefined.
export const guestClashFor = (db, tid, inD, outD) => (tid ? db.allocs.find(a => a.tid === tid && holdsNights(a, inD, outD)) : undefined);
// The tenant an approved reservation would be booked under (same rule as the server: same name AND same phone or email).
export const resTenant = (db, r) => {
  const key = c => { const x = String(c || '').trim().toLowerCase(); if (x.includes('@')) return x; const d = x.replace(/\D+/g, ''); return d.length > 10 ? d.slice(-10) : d; };
  const k = key(r.contact);
  if (!k) return undefined;
  return (db.tenants || []).find(t => String(t.name).trim().toLowerCase() === String(r.name).trim().toLowerCase()
    && (key(t.email) === k || key(t.phone) === k));
};

export const freeBeds = (db, r) =>
  r.free !== undefined ? r.free : r.beds - db.allocs.filter(a => a.room === r.id && activeStay(a)).length;

// Bill amount for a stay: monthly rate per full 30 nights (when set), nightly rate for the rest, but the
// leftover nights never cost more than one more month. Same rule as stayAmount() on the server.
export const stayAmount = (room, inD, outD) => {
  if (!room) return 0;
  const n = nights(inD, outD);
  const rate = Number(room.rate || 0);
  const mrate = Number(room.mrate || 0);
  if (mrate > 0 && n >= 30) return Math.floor(n / 30) * mrate + Math.min((n % 30) * rate, mrate);
  return n * rate;
};

const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

// The same stayAmount() in words, e.g. ['1 month × ₱9,000.00', '29 nights (capped at 1 month, ₱9,000.00)'].
export const stayParts = (room, inD, outD) => {
  const n = nights(inD, outD);
  const rate = Number(room.rate || 0);
  const mrate = Number(room.mrate || 0);
  if (!(mrate > 0 && n >= 30)) return [plural(n, 'night') + ' × ' + money(rate)];
  const rest = n % 30;
  const parts = [plural(Math.floor(n / 30), 'month') + ' × ' + money(mrate)];
  if (rest) parts.push(rest * rate >= mrate ? plural(rest, 'night') + ' (capped at 1 month, ' + money(mrate) + ')' : plural(rest, 'night') + ' × ' + money(rate));
  return parts;
};

// A reservation's stay in words: "Dec 3 → Dec 6 · 3 nights · 2 beds" (older ones have no check-out: one night).
export const resBeds = r => Math.max(1, Number(r.beds) || 1);
export const resStay = r => {
  const out = r.out && r.out > r.date ? r.out : addDays(r.date, 1);
  const n = nights(r.date, out);
  const b = resBeds(r);
  return fmtD(r.date) + ' → ' + fmtD(out) + ' · ' + n + ' night' + (n === 1 ? '' : 's') + (b > 1 ? ' · ' + b + ' beds' : '');
};

// A bill made for a stay (it has a stay or a room) rather than an extra charge the admin added.
export const isStayBill = b => !!(b.alloc || b.room);

// How a stay bill's amount was computed: { text, ok }. ok is false when the bill no longer matches the room's
// current rates (the admin edited the bill or changed the rate after booking). null for extra charges.
export const billMath = (db, b) => {
  if (!isStayBill(b)) return null;
  const a = b.alloc && db.allocs.find(x => x.id === b.alloc);
  const d = String(b.desc || '').match(/(\d{4}-\d{2}-\d{2}) → (\d{4}-\d{2}-\d{2})/);
  const inD = a ? a.in : d && d[1];
  const outD = a ? a.out : d && d[2];
  const room = db.rooms.find(r => r.id === (a ? a.room : b.room));
  if (!room || !inD || !outD) return null;
  const amt = stayAmount(room, inD, outD);
  const parts = stayParts(room, inD, outD);
  return Math.abs(amt - Number(b.amt)) < 0.005
    ? { ok: true, text: parts.join(' + ') + ' = ' + money(amt) }
    : { ok: false, text: 'Adjusted: the current rates (' + parts.join(' + ') + ') give ' + money(amt) };
};

export const inRange = (date, from, to) => {
  if (!date) return false;
  const d = String(date).slice(0, 10);
  return (!from || d >= from) && (!to || d <= to);
};

// [from, to] (Y-m-d) for a period key: today | week (Mon–Sun) | month | year | custom.
export const periodRange = (key, from, to) => {
  const now = new Date();
  const t = ymd(now);
  if (key === 'today') return [t, t];
  if (key === 'week') {
    const back = (now.getDay() + 6) % 7; // days since Monday
    const mon = addDays(t, -back);
    return [mon, addDays(mon, 6)];
  }
  if (key === 'month') {
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return [t.slice(0, 8) + '01', ymd(last)];
  }
  if (key === 'year') return [t.slice(0, 4) + '-01-01', t.slice(0, 4) + '-12-31'];
  let a = from || t;
  let b = to || a;
  if (b < a) [a, b] = [b, a];
  return [a, b];
};

// ----- Limits & alerts (Settings › Limits & alerts; the server keeps and checks the same numbers) -----
// key: [default, least, most, label, unit, help]
export const LIMITS = {
  ahead: [180, 1, 365, 'How far ahead', 'days', 'Guests on the website can pick a move-in date up to this many days from today.'],
  maxNights: [365, 1, 730, 'Longest stay', 'nights', 'The most nights one stay can be, on the website and at the desk.'],
  units: [4, 1, 26, 'Units per request', 'units', 'The most units one guest can ask for in one website request.'],
  waiting: [2, 1, 10, 'Waiting requests per guest', 'requests', 'How many requests one guest (same phone or email) can have waiting at once.'],
  resHours: [24, 1, 168, 'Request not decided', 'hours', 'A reservation or walk-in request still waiting for a decision after this long.'],
  billDays: [3, 1, 60, 'Bill unpaid', 'days', 'An unpaid bill this many days after its date.'],
  maintDays: [2, 1, 30, 'Repair not fixed', 'days', 'A maintenance report still not fixed this many days after it was made.'],
  inqHours: [24, 1, 168, 'Inquiry unanswered', 'hours', 'A guest inquiry with no answer after this long.'],
  almostFull: [2, 0, 50, 'Almost full warning', 'units', 'Warn on the dashboard and in Allocation when the free units tonight drop to this or fewer. 0 turns it off.'],
  noShowHours: [24, 1, 168, 'Mark no-show after', 'hours', 'Counted from the check-in time on the check-in date. A reserved guest who has not checked in by then is marked No-show by itself: the unit is freed and the unpaid stay bill removed. "Arriving late" on a reservation moves this later.'],
  lockTries: [5, 3, 10, 'Wrong passwords before lock', 'tries', 'A staff account locks after this many wrong passwords in a row.'],
  lockMinutes: [15, 1, 120, 'Lock time', 'minutes', 'How long a locked account stays locked. The admin can unlock it sooner in User Management.'],
};
// The thresholds in use (from the server; the defaults while they are not loaded).
export const limitsOf = db => {
  const raw = (db && (db.limits || (db.settings && db.settings.limits))) || {};
  const out = {};
  Object.entries(LIMITS).forEach(([k, [def, lo, hi]]) => { const v = Number(raw[k]); out[k] = Number.isInteger(v) && v >= lo && v <= hi ? v : def; });
  return out;
};
// True when the server flagged this item as past its alert threshold (col: res | bills | maint | inq).
export const isLate = (db, col, id) => !!(db && db.late && (db.late[col] || []).includes(id));
// Free units tonight in rooms that are open, and the number to warn about when the inn is almost full (null = fine).
export const freeTonight = db => db.rooms.filter(r => r.status !== 'Maintenance').reduce((n, r) => n + Math.max(0, Number(r.free) || 0), 0);
export const almostFull = db => {
  const L = limitsOf(db);
  const f = freeTonight(db);
  return L.almostFull > 0 && f <= L.almostFull ? f : null;
};
