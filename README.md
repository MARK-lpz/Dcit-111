# Tuluyan Inn — CodeIgniter 4

Tuluyan Inn is a hotel/dormitory management system using CodeIgniter 4, PHP, SQLite, and a React (UMD + htm, no build step) browser interface.

## Requirements

- PHP 8.1 or newer
- Composer
- PHP SQLite3, JSON and mbstring extensions

## Start locally

```bash
composer install
cp .env.example .env
php spark serve
```

The application creates its SQLite database and demo data on first request. The guest site and the staff portal are two separate entry points ("dual domain"); neither links to the other:

- **Guest site** – <http://localhost:8080/> (no account needed)
- **Staff portal** – <http://localhost:8080/staff>, or <http://staff.localhost:8080/> (any host name that starts with `staff.` opens the staff portal at `/`, e.g. `staff.tuluyaninn.ph`)

Old `/#/staff` links on the guest site are sent to the staff portal. Both pages also work when the app lives in a subfolder (e.g. Apache at `/tuluyan-inn/public/` and `/tuluyan-inn/public/staff`).

Staff accounts are created by the administrator in User Management.

### Staff sign-in

Staff sign in with their **username** (or email) and password. Usernames are 3–30 characters: lowercase letters, numbers, dot, underscore or hyphen, starting with a letter or number. The admin sets them in User Management; users see theirs (read-only) in Profile (⋮ menu). **Forgot Password?** on the sign-in screen sends a request to the admins' bell; the admin then resets the password in User Management and gives the user the new one.

## Guest page (no account)

Guests do not create accounts. The public guest page works like a reservation website:

| Page | Address | What the guest does |
|---|---|---|
| Rooms | `/#/rooms` | Sees the rooms, pictures, nightly and monthly prices, free beds, and the latest guest announcements |
| Reserve | `/#/reserve` | Enters name, contact (phone or email), room and move-in date, and gets a reference number such as `TI-482913` |
| Check status | `/#/status` | Types the reference number to see Pending, Approved or Declined. Reservations made on the same phone or computer are remembered under "Reservations made on this device" and update by themselves |
| Contact us | `/#/contact` | Sends a question to the front desk |

New reservations and messages go to the admin's and employees' bell. The admin approves or declines in Allocation (or on the dashboard); approving creates the tenant record, the stay and its bill. In Settings → Hotel (⋮ menu) the admin can switch **Accept online reservations** off: the guest page then still shows rooms and prices but asks guests to call or message. Old guest (tenant) accounts from earlier versions can no longer sign in; the admin can delete them in User Management.

## How the admin and employee sides work together

The admin owns the master data and the decisions; the employee does the day-to-day work. Each side gets a bell notification when the other side does something that concerns it, and every screen refreshes itself every 20 seconds.

| Admin module | Employee module | Connection |
|---|---|---|
| Dashboard | Dashboard | Same live occupancy, arrivals, departures and open maintenance; the admin also sees money, pending reservations and staff activity |
| User Management | – | Admin creates employee accounts; a password reset notifies the user |
| Room Management (add, edit, delete, nightly and monthly rates) | Room Status (status only) | Employee status change → admin bell; admin add/delete/rate change → employee bell |
| Allocation (approve reservations, allocate, check-in/out, cancel) | Allocation (check-in and check-out) | New allocation or approved reservation → employee "New arrival"; check-in/out → the other side; check-out with an unpaid balance → admin Billing bell |
| Tenant Records (full) | Tenant Records (add and edit) | Employee add/edit → admin bell; renaming a tenant updates their stays and bills |
| Billing & Payments (add, edit, delete charges; record payments) | Billing & Payments (record payments and print receipts only) | A bill is created automatically for every allocation; payments by Cash or GCash (reference number required); a payment recorded by the employee → admin Billing bell |
| Maintenance Requests (all, delete) | Maintenance Requests (report, update status) | New request / status change → the other side; resolved → the reporter. "Take room out of service" puts the room in Maintenance until the last request is resolved |
| Announcements (post with audience) | Announcements (read) | New post → employees; posts for All or Guests also show on the guest page |
| Reports (occupancy, visitors, financial) | Reports (occupancy, visitors) | Financial data is never sent to employees |
| Settings → Hotel (⋮ menu; hotel profile, online reservations on/off) | – | Settings change → employee bell |
| Activity Logs | – | Every action by every role is logged together with the role |
| Settings → Backup & Restore (⋮ menu) | – | Admin password required; restore or demo reset → employee bell |
| Profile, Settings → Appearance (⋮ menu) | Profile, Settings → Appearance (⋮ menu) | Color mode, compact view and text size are saved to each account |

Guests use the public guest page (above); new online reservations and inquiries ring both staff bells.

## API summary

All endpoints are under `/api` and use JSON. Staff endpoints need an `Authorization: Bearer <token>` header; the public guest endpoints need nothing. Errors are returned as `{ "error": "..." }` with a 4xx status.

Public guest endpoints (no account, rate limited per IP address):

- `GET /public` — hotel profile (`name`, `cur`, `cin`, `cout`, `email`, `phone`, `online`), rooms with `free` beds and `bookable`, the latest 10 guest announcements, and `today`. No guest names or stays.
- `POST /public/res` (`name`, `contact`, `room`, `date`) — creates a Pending reservation and returns its `ref`. Contact must be a phone number or an email; the move-in date must be from today up to one year ahead; refused when online reservations are off, the room is full or under maintenance, or the same reservation is already pending. 10 per hour.
- `GET /public/res/{ref}` — `status`, `message`, room, move-in date and a short name (e.g. "Isabella S."); never the contact details. 30 unknown reference numbers per 10 minutes.
- `POST /public/inq` (`name`, `contact`, `msg`) — message to the front desk. 5 per hour.

Staff endpoints:

- `POST /auth/login` (`login` = username or email, `password`; staff only), `POST /auth/forgot` (`login`; always answers `{ "ok": true }`, rate limited), `GET /auth/me`, `PUT /auth/profile` (`name`, `phone`, `theme`), `POST /auth/password`
- `GET /data` — everything the signed-in role may see, plus `notes` (bell), `unread` and `me`
- `POST /users` (`name`, `username`, `email`, `role`, `password`, `phone`), `PUT /users/{id}` (also `username`), `POST /users/{id}/reset`, `DELETE /users/{id}` (admin)
- `POST|PUT|DELETE /rooms|tenants|maint|ann[/id]`, `DELETE /inq/{id}` — permissions enforced per role
- `POST /allocs` (admin), `POST /allocs/{id}/checkin|checkout` (staff), `POST /allocs/{id}/cancel` (admin), `DELETE /allocs/{id}` (admin)
- `POST /bills` (admin), `PUT /bills/{id}` (unpaid only), `POST /bills/{id}/pay` (`method` Cash|GCash, `refno`)
- `PUT /res/{ref}` (admin: Approved|Declined), `DELETE /res/{ref}` (admin)
- `POST /notes/read` (`ids` optional) — mark notifications read
- `PUT /settings` (also `online`: true/false), `POST /backup`, `POST /restore`, `POST /reset` (admin; the last three require the admin's password)

Bill amount for a stay: nights × nightly rate, or, when the room has a monthly rate and the stay is 30 nights or more, every 30 nights cost the monthly rate.

## Upgrading an existing database

Databases created by the first version are upgraded automatically on the first request (schema version 2): new user, log and notification columns/tables are added, stays and bills get the tenant id, maintenance requests get room ids, and announcements get the audience "All". Version 1 backups can still be restored. Accounts created before usernames existed get one automatically from the part of their email before the @ (e.g. `juan@example.com` → `juan`; a number is added if it is already taken).

## Production setup

Set `CI_ENVIRONMENT = production`, configure `app.baseURL`, set `DEMO = false`, and provide a long random `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_USERNAME` (default `admin`) and `ADMIN_PASSWORD` in `.env` or the hosting environment. Serve the `public/` directory as the document root over HTTPS. Keep `writable/` private and on persistent storage because it contains the SQLite database.

Optional environment variables: `APP_TIMEZONE` (default `Asia/Manila`, used for "today", check-in/out times and bill dates) and `TULUYAN_DB` (path to another SQLite file, useful for isolated tests).

API authentication uses signed one-hour bearer tokens, with the account's active state and role reloaded from SQLite on each request. Sign-in and the public guest endpoints are rate limited per IP (set `TRUST_PROXY=1` behind a reverse proxy so the `X-Forwarded-For` address is used), and an account is locked for 15 minutes after 5 failed sign-ins (admins are notified).

## Structure

```text
app/Controllers/ApiController.php  JSON API, permissions, notifications and database bootstrap
app/Controllers/Home.php           UI entry points: guest site ("/") and staff portal ("/staff" or a staff.* host)
app/Views/guest.php                Guest site page shell (loads assets/js/guest.js)
app/Views/staff.php                Staff portal page shell (loads assets/js/staff.js)
public/assets/                     Browser interface (React + htm ES modules, no build step)
writable/tuluyan.sqlite            SQLite database (created on first request)
```

The browser interface in `public/assets/`:

```text
css/base.css                 Design tokens, light/dark themes, resets
css/layout.css               Staff shell: sidebar, top bar, notification dropdown, page frame
css/elements.css             Buttons, tables, badges, forms, modal, tabs, toast
css/staff.css                Dashboard pieces, room cards, reports
css/login.css                Loading screen and staff sign-in (follows the light/dark theme)
css/guest.css                Public guest website
css/responsive.css           Narrow screens, reduced motion, print
js/guest.js                  Guest site entry (mounts the Portal)
js/staff.js                  Staff portal entry (mounts App)
js/App.js                    Staff shell: sign-in, session, 20 s refresh, notifications, routing
js/lib/                      Helpers with no UI: react.js, format.js, data.js, files.js, api.js
js/components/               Reusable UI elements (Icon, Badge, Button, Form, Page, Table, Stat, RoomImg, Appearance)
js/components/layout/        Error boundary (Guard) and notification bell (Bell) of the staff shell
js/components/index.js       Re-exports every element; pages import elements from here
js/pages/auth/Login.js       Staff sign-in (username or email) and the Forgot Password request
js/pages/admin/              Admin-only modules (Users, Settings, ActivityLogs, Backup) and menu.js
js/pages/employee/menu.js    Employee sidebar
js/pages/shared/             Modules used by both roles (Dashboard, Rooms, Allocation, Tenants, Billing, Maintenance, Announcements, Reports, Account)
js/pages/guest/              Public guest website: Portal.js (tabs and routing), RoomListing, Reserve, Status, Contact
```

Each role's sidebar (page id, label, icon, page) is listed in `js/pages/admin/menu.js` and `js/pages/employee/menu.js`; `App.js` builds the menu and page routes from those two files. The stylesheets are loaded in the order above.
