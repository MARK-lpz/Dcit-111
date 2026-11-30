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
