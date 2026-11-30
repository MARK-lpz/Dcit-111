// Admin sidebar: the admin modules in menu order (page id, label, icon, page component).
import Dashboard from '../shared/Dashboard.js';
import Users from './Users.js';
import Rooms from '../shared/Rooms.js';
import Allocation from '../shared/Allocation.js';
import Calendar from '../shared/Calendar.js';
import Tenants from '../shared/Tenants.js';
import Billing from '../shared/Billing.js';
import Maintenance from '../shared/Maintenance.js';
import Announcements from '../shared/Announcements.js';
import Inquiries from '../shared/Inquiries.js';
import Reports from '../shared/Reports.js';
import ActivityLogs from './ActivityLogs.js';

export default [
  { id: 'dashboard', label: 'Dashboard', icon: 'home', page: Dashboard },
  { id: 'users', label: 'User Management', icon: 'users', page: Users },
  { id: 'rooms', label: 'Room Management', icon: 'bed', page: Rooms },
  { id: 'allocation', label: 'Allocation', icon: 'key', page: Allocation },
  { id: 'calendar', label: 'Occupancy Calendar', icon: 'cal', page: Calendar },
  { id: 'tenants', label: 'Tenant Records', icon: 'user', page: Tenants },
  { id: 'billing', label: 'Billing & Payments', icon: 'card', page: Billing },
  { id: 'maint', label: 'Maintenance Requests', icon: 'tool', page: Maintenance },
  { id: 'ann', label: 'Announcements', icon: 'mega', page: Announcements },
  { id: 'inq', label: 'Guest Inquiries', icon: 'msg', page: Inquiries },
  { id: 'reports', label: 'Reports', icon: 'chart', page: Reports },
  { id: 'logs', label: 'Activity Logs', icon: 'log', page: ActivityLogs },
];
