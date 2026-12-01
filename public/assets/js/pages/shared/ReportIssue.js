// Report Issue (employees), the same form wherever it is opened: the Maintenance page, a room card,
// the dashboard room cards, or a bed's popup (those fill in the room and bed).
// Like Break and Chill: pick its category, where it is, and describe it (10+ characters).
// It warns when that room already has an open report of that category. Closing the room is the admin's
// decision (from the report's details or Room Management). The admin gets a bell that opens the details.
import { html } from '../../lib/react.js';
import { act } from '../../lib/api.js';
import { roomName, unitCode, unitPlace } from '../../lib/data.js';

export const ISSUE_TYPES = ['Plumbing', 'Electrical', 'Aircon', 'Bed / furniture', 'Cleaning', 'Guest complaint', 'Other'];
// Problems that usually make a room unusable: the form suggests taking the room out of service.
const SERIOUS = ['Plumbing', 'Electrical', 'Aircon'];
export const MIN_ISSUE = 10;

// The kind of an older report saved before it had one, read from its text.
const GUESS = [
  // Aircon first: "Aircon dripping water" is an aircon problem, not plumbing.
  [/aircon|air ?con|a\/c|\bac\b|cooling|fan/i, 'Aircon'],
  [/leak|drain|faucet|toilet|shower|water|pipe|clog|flush|sink/i, 'Plumbing'],
  [/light|bulb|outlet|socket|switch|power|electric|wire|breaker/i, 'Electrical'],
  [/bed|bunk|ladder|mattress|chair|table|door|lock|drawer|cabinet|locker|furniture/i, 'Bed / furniture'],
  [/clean|dirty|smell|pest|cockroach|bed ?bug|ant|trash/i, 'Cleaning'],
  [/guest|complain|noise|noisy|rude/i, 'Guest complaint'],
];
export const issueType = m => m.type || (GUESS.find(([re]) => re.test(m.issue || '')) || [0, 'Other'])[1];
export const ISSUE_ICON = {
  Plumbing: 'drop', Electrical: 'lamp', Aircon: 'snow', 'Bed / furniture': 'bed', Cleaning: 'towel', 'Guest complaint': 'msg', Other: 'tool',
};
export const bedsOf = r => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.slice(0, Math.max(0, Math.min(26, Number((r && r.beds) || 0)))).split('');
export const whereOf = (db, m) => unitPlace(db, m.room, m.bed);

// Opens the form in the page's modal. preset: { room, bed, type }.
export function reportIssue(c, sm, preset = {}) {
  const { db, role } = c;
  const adm = role === 'admin';
  const room = id => db.rooms.find(r => r.id === id);
  const openSame = v => db.maint.find(m => m.status !== 'Resolved' && m.room === v.room && issueType(m) === v.type
    && (!v.bed || !m.bed || m.bed === v.bed));
  // "Send it anyway" for a report that looks like a repeat (kept outside the form's values on purpose).
  // Holds the id of the open report the user confirmed; a different match needs a new tick.
  let sameOk = '';

  sm({
    title: 'Report an issue',
    note: adm ? 'Employees get a bell with the details.' : 'The admin gets a bell with the details and fixes it or assigns it.',
    wide: 'md',
    fields: [
      { k: 'type', l: 'Category', t: 'select', o: ISSUE_TYPES.map(x => [x, x]), ph: 'Select a category…', side: 'L' },
      { k: 'room', l: 'Room', t: 'select', o: db.rooms.map(r => [r.id, r.name + (r.status === 'Maintenance' ? ' (out of service)' : '')]), side: 'L' },
      { k: 'bed', l: 'Unit (optional)', t: 'select', opt: true, ph: 'The whole room', o: v => bedsOf(room(v.room)).map(b => [b, unitCode(room(v.room), b)]), dis: v => !v.room, side: 'L' },
      { k: 'issue', l: 'Description', t: 'textarea', rows: 8, side: 'R', ph: 'What is wrong? e.g. faucet keeps dripping, the bunk ladder is loose, no power in the outlet by the window' },
    ],
    init: { type: preset.type || '', room: preset.room || '', bed: preset.bed || '' },
    cta: 'Send report',
    extra: v => {
      const r = room(v.room);
      const dup = v.room && v.type ? openSame(v) : null;
      const len = String(v.issue || '').trim().length;
      return html`<div className="ri-notes">
        ${len > 0 && len < MIN_ISSUE && html`<p className="ri-note warn">Write at least ${MIN_ISSUE} characters so whoever fixes it knows what to do (${len}/${MIN_ISSUE}).</p>`}
        ${dup && html`<div className="ri-note warn" role="status">
          <b>${roomName(db, dup.room)} already has an open ${issueType(dup).toLowerCase()} report</b>
          <span>“${dup.issue}” · ${dup.by ? 'by ' + dup.by + ' · ' : ''}${dup.status === 'In Progress' ? 'being fixed' : 'not started yet'}. ${adm ? 'Employees know' : 'The admin has it'}; no need to report it again.</span>
          <label className="chk"><input type="checkbox" key=${dup.id} defaultChecked=${sameOk === dup.id} onChange=${e => { sameOk = e.target.checked ? dup.id : ''; }}/><span>This is a different problem, send it anyway</span></label>
        </div>`}
        ${r && SERIOUS.includes(v.type) && r.status !== 'Maintenance' && html`<p className="ri-note">${v.type} problems can make a room unusable. The admin decides whether to close ${r.name} for repairs.</p>`}
        ${r && r.status === 'Maintenance' && html`<p className="ri-note">${r.name} is already out of service.</p>`}
      </div>`;
    },
    onSave: async v => {
      const issue = String(v.issue || '').trim();
      if (!v.type) return c.say('Choose a category');
      if (!v.room) return c.say('Choose the room');
      if (issue.length < MIN_ISSUE) return c.say('Describe the issue in at least ' + MIN_ISSUE + ' characters');
      const dup = openSame(v);
      if (dup && sameOk !== dup.id) return c.say('That room already has an open ' + v.type.toLowerCase() + ' report. Tick “send it anyway” if this is a different problem.');
      const body = { type: v.type, room: v.room, bed: bedsOf(room(v.room)).includes(v.bed) ? v.bed : '', issue };
      const r = await act(c, 'POST', '/maint', body,
        v.type + ' issue reported for ' + unitPlace(db, v.room, body.bed)
        + ' · ' + (adm ? 'employees' : 'admin') + ' notified');
      if (r) sm(null);
    },
  });
}
