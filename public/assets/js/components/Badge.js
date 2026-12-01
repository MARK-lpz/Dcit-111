// Status badge: TONE maps a status word to its colour, Badge draws it.
import { html } from '../lib/react.js';

export const TONE = {
  Available: 'ok', 'Checked In': 'ok', Paid: 'ok', Approved: 'ok', Resolved: 'ok',
  Pending: 'warn', Reserved: 'warn', Unpaid: 'warn', Cleaning: 'warn', Medium: 'warn',
  'In Progress': 'inf', Occupied: 'inf',
  Low: 'mut', 'Checked Out': 'mut', Cancelled: 'mut', 'No-show': 'mut',
  Declined: 'bad', Maintenance: 'bad', Open: 'bad', High: 'bad',
  Admin: 'inf', Employee: 'mut', Tenant: 'ok', System: 'mut', Guest: 'mut',
  Active: 'ok', Locked: 'warn', Disabled: 'bad', Overdue: 'bad',
  All: 'mut', Staff: 'inf', Tenants: 'ok',
  Cash: 'ok', GCash: 'inf',
  Stay: 'inf', 'Extra charge': 'mut',
  Answered: 'ok', Waiting: 'warn', 'Walk-in': 'inf',
};
export const Badge = ({ t }) => html`<span className=${'badge ' + (TONE[t] || 'mut')}>${t}</span>`;
