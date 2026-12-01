<?php
namespace App\Controllers;

use CodeIgniter\Controller;
use CodeIgniter\Database\BaseConnection;
use Throwable;

/**
 * JSON API for Tuluyan Inn: the staff app (admin and employee) and the
 * public guest website (/public/..., no account needed).
 *
 * Storage: SQLite. Business records live in the `docs` table (col, id, json);
 * accounts, logs, notifications and settings have their own tables.
 * The server is the only place where permissions are enforced.
 */
class ApiController extends Controller
{
    private const SCHEMA = 2;
    private const STAFF = ['admin', 'employee'];
    /** 'tenant' is only kept for old guest accounts, which can no longer sign in. */
    private const ALL_ROLES = ['admin', 'employee', 'tenant'];
    private const NO_GUEST_ACCOUNTS = 'Guest accounts are no longer used. Use the reservation form on the guest page.';
    private const TOO_MANY = 'Too many requests. Please wait a few minutes and try again.';
    private const BAD_USERNAME = 'Username must be 3–30 characters: lowercase letters, numbers, dot, underscore or hyphen, starting with a letter or number';
    private const USERNAME_TAKEN = 'That username is already taken';

    private BaseConnection $db;
    private ?array $user = null;
    private string $secret;

    private array $cols = ['rooms', 'tenants', 'allocs', 'bills', 'maint', 'ann', 'res', 'inq', 'creq'];

    /** Field whitelist per collection (schema v2). */
    private array $fields = [
        // code: prefix of the unit codes (DMR → DMR-001, DMR-002 …); '' = the name's initials.
        'rooms'   => ['name', 'code', 'beds', 'rate', 'mrate', 'desc', 'status', 'photo', 'rules', 'bedtype', 'size'],
        'tenants' => ['name', 'phone', 'country', 'email'],
        'allocs'  => ['tenant', 'tid', 'room', 'bed', 'in', 'out', 'status', 'cin_at', 'cin_by', 'cout_at', 'cout_by'],
        // rcpt: receipt number shared by bills paid together (POST /bills/pay); '' for bills paid one by one.
        'bills'   => ['tenant', 'tid', 'alloc', 'room', 'bed', 'desc', 'amt', 'status', 'date', 'paid_at', 'method', 'refno', 'recv_by', 'recv_id', 'rcpt'],
        // type: what kind of problem (Report Issue form); bed: '' = the whole room; at: when it was reported.
        'maint'   => ['room', 'bed', 'type', 'issue', 'priority', 'status', 'date', 'at', 'by', 'by_id', 'resolved_at', 'resolved_by'],
        // pin = 'yes': shown first (on the staff board and the guest page); only one at a time.
        'ann'     => ['title', 'body', 'date', 'aud', 'by', 'pin'],
        'res'     => ['ref', 'owner', 'name', 'contact', 'room', 'date', 'out', 'beds', 'note', 'status', 'decided_by', 'reason', 'src', 'by', 'by_id'],
        // claim_* = who is replying right now; spam = 'yes' for junk or rude messages; res = booking made from it.
        'inq'     => ['name', 'contact', 'topic', 'msg', 'date', 'ans_by', 'ans_id', 'ans_at', 'ans_note', 'claim_by', 'claim_id', 'claim_at', 'spam', 'spam_by', 'res'],
        // Extra charges an employee asks the admin to add (approved → a bill is created).
        'creq'    => ['tenant', 'tid', 'desc', 'amt', 'status', 'by', 'by_id', 'date', 'decided_by', 'reason', 'bill'],
    ];

    private array $numeric = ['beds', 'rate', 'mrate', 'amt', 'size'];

    /** Longer text fields; every other string is limited to 200 characters. */
    private array $longText = ['desc', 'body', 'msg', 'issue', 'rules', 'note', 'ans_note'];

    /** Shared facilities the inn can list on the guest home page. */
    /**
     * Thresholds the admin sets in Settings > Limits & alerts: key => [default, least, most, label].
     * Booking limits are checked by the server; alert levels decide when something is flagged as overdue.
     */
    private const LIMITS = [
        'ahead'       => [180, 1, 365, 'How far ahead'],              // website: latest move-in, days from today
        'maxNights'   => [365, 1, 730, 'Longest stay'],               // nights in one stay, website and desk
        'units'       => [4, 1, 26, 'Units per request'],             // units in one website request
        'waiting'     => [2, 1, 10, 'Waiting requests per guest'],    // pending requests one guest (phone/email) may have
        'resHours'    => [24, 1, 168, 'Request not decided'],         // hours a request may wait before it is overdue
        'billDays'    => [3, 1, 60, 'Bill unpaid'],                   // days after the bill date
        'maintDays'   => [2, 1, 30, 'Repair not fixed'],              // days after the report
        'inqHours'    => [24, 1, 168, 'Inquiry unanswered'],          // hours after the inquiry
        'almostFull'  => [2, 0, 50, 'Almost full warning'],           // free units tonight at or below this (0 = off)
        'noShowHours' => [24, 1, 168, 'Mark no-show after'],          // hours after the check-in time on the check-in date (a late-arrival hold moves it later)
        'lockTries'   => [5, 3, 10, 'Wrong passwords before lock'],
        'lockMinutes' => [15, 1, 120, 'Lock time'],
    ];

    /** Tables whose changes the screens must see; a trigger on each counts every insert, update and delete (see ensureRev). */
    private const REV_TABLES = ['docs', 'kv', 'users', 'notes', 'logs'];

    private const FACILITIES = ['kitchen', 'laundry', 'lounge', 'rooftop', 'wifi', 'cctv', 'desk24', 'parking', 'water', 'study'];

    /** Amenities a room can list (the guest page shows them with icons). */
    private const AMENITIES = ['ac', 'fan', 'wifi', 'lockers', 'privbath', 'sharedbath', 'hotshower', 'tv', 'light', 'desk', 'towels', 'parking'];

    private array $enum = [
        'rooms.status'   => ['Available', 'Occupied', 'Cleaning', 'Maintenance'],
        'rooms.bedtype'  => ['', 'Bunk beds', 'Single beds', 'Double bed', 'Queen bed'],
        'allocs.status'  => ['Reserved', 'Checked In', 'Checked Out', 'Cancelled', 'No-show'],
        'bills.status'   => ['Unpaid', 'Paid'],
        'bills.method'   => ['', 'Cash', 'GCash'],
        'maint.status'   => ['Open', 'In Progress', 'Resolved'],
        'maint.priority' => ['Low', 'Medium', 'High'],
        'maint.type'     => ['', 'Plumbing', 'Electrical', 'Aircon', 'Bed / furniture', 'Cleaning', 'Guest complaint', 'Other'],
        'ann.aud'        => ['All', 'Staff', 'Tenants'],
        'ann.pin'        => ['', 'yes'],
        'res.status'     => ['Pending', 'Approved', 'Declined'],
        'inq.topic'      => ['', 'Rates & payment', 'Booking', 'Long stay', 'Facilities', 'Other'],
        'res.src'        => ['', 'walkin'],
        'creq.status'    => ['Pending', 'Approved', 'Declined'],
    ];

    // ------------------------------------------------------------------
    // Entry point
    // ------------------------------------------------------------------

    public function handle()
    {
        // TULUYAN_DB (optional) points the app at another SQLite file, e.g. for isolated tests.
        $file = (string)getenv('TULUYAN_DB');
        $this->db = $file !== ''
            ? db_connect(array_merge(config('Database')->default, ['database' => $file]), false)
            : db_connect();
        try {
            date_default_timezone_set((string)(getenv('APP_TIMEZONE') ?: 'Asia/Manila'));
            $this->secret = (string)(getenv('JWT_SECRET') ?: 'tuluyan-change-this-secret-before-production');

            $method = strtoupper($this->request->getMethod());
            $path = trim((string)$this->request->getUri()->getPath(), '/');
            $path = preg_replace('#^index\.php/?#', '', $path);
            $path = preg_replace('#^api/?#', '', $path);
            // The screens ask "did anything change?" every few seconds: answered before the full start-up, so it stays tiny and fast.
            if ($method === 'GET' && $path === 'sync') {
                return $this->sync();
            }
            $this->initialize();
            $this->noShowSweep();
            $parts = $path === '' ? [] : array_map('rawurldecode', explode('/', $path));
            // Photos are returned as images, not JSON, and cached by the browser (a new upload gets a new id).
            if ($method === 'GET' && count($parts) === 3 && $parts[0] === 'public' && $parts[1] === 'media') {
                return $this->serveMedia($parts[2]);
            }

            try {
                $body = $this->request->getJSON(true) ?? [];
            } catch (Throwable $e) {
                $this->fail(400, 'Invalid JSON');
            }
            if (!is_array($body)) {
                $this->fail(400, 'Invalid JSON');
            }

            $result = $this->dispatch($method, $parts, $body);
            return $this->compressed($this->response->setJSON($result)->setStatusCode(200)->noCache());
        } catch (ApiFailure $e) {
            return $this->response->setJSON(['error' => $e->getMessage()])->setStatusCode($e->status)->noCache();
        } catch (Throwable $e) {
            log_message('error', 'Tuluyan API error: {message} in {file}:{line}', [
                'message' => $e->getMessage(), 'file' => $e->getFile(), 'line' => $e->getLine(),
            ]);
            return $this->response->setJSON(['error' => 'Something went wrong on the server'])->setStatusCode(500)->noCache();
        }
    }

    private function dispatch(string $m, array $p, array $b): array
    {
        // The guest website needs no account; a staff token sent along is ignored there.
        if ($p && $p[0] === 'public') {
            $this->user = null;
            return $this->publicApi($m, $p, $b);
        }

        $this->user = $this->authenticatedUser();
        $key = implode('/', $p);

        switch ($m . ' ' . $key) {
            case 'GET info':
                return ['demo' => getenv('DEMO') !== 'false'];
            case 'POST auth/register':
                $this->fail(404, self::NO_GUEST_ACCOUNTS);
            case 'POST auth/login':
                return $this->login($b);
            case 'POST auth/forgot':
                return $this->forgot($b);
            case 'GET auth/me':
                return $this->publicUser($this->requireUser());
            case 'PUT auth/profile':
                return $this->profile($b);
            case 'POST auth/password':
                return $this->password($b);
            case 'GET data':
                return $this->data();
            case 'PUT settings':
                return $this->settings($b);
            case 'POST media':
                return $this->uploadMedia($b);
            case 'PUT showcase':
                return $this->saveShowcase($b);
            case 'POST backup':
                return $this->backup($b);
            case 'POST restore':
                return $this->restore($b);
            case 'POST reset':
                return $this->reset($b);
            case 'POST notes/read':
                return $this->readNotes($b);
            case 'POST notes/clear':
                return $this->clearNotes($b);
        }

        if ($p && $p[0] === 'users') {
            return $this->users($m, $p, $b);
        }
        if ($p && in_array($p[0], $this->cols, true)) {
            return $this->collection($m, $p, $b);
        }
        $this->fail(404, 'Not found');
    }

    // ------------------------------------------------------------------
    // Schema, migration and demo data
    // ------------------------------------------------------------------

    private function initialize(): void
    {
        $this->db->query('CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,username TEXT NOT NULL DEFAULT \'\',role TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,salt TEXT NOT NULL,hash TEXT NOT NULL,fails INTEGER NOT NULL DEFAULT 0,lock_until INTEGER NOT NULL DEFAULT 0,phone TEXT NOT NULL DEFAULT \'\',theme TEXT NOT NULL DEFAULT \'system\')');
        $this->db->query('CREATE TABLE IF NOT EXISTS docs(col TEXT NOT NULL,id TEXT NOT NULL,json TEXT NOT NULL,PRIMARY KEY(col,id))');
        $this->db->query('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL)');
        $this->db->query('CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT,t TEXT NOT NULL,u TEXT NOT NULL,m TEXT NOT NULL,r TEXT NOT NULL DEFAULT \'\')');
        $this->db->query('CREATE TABLE IF NOT EXISTS auth_attempts(ip TEXT NOT NULL,t INTEGER NOT NULL)');
        $this->db->query('CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY AUTOINCREMENT,uid TEXT NOT NULL,t TEXT NOT NULL,type TEXT NOT NULL,msg TEXT NOT NULL,page TEXT NOT NULL DEFAULT \'\',read INTEGER NOT NULL DEFAULT 0,act INTEGER NOT NULL DEFAULT 0)');
        $this->db->query('CREATE INDEX IF NOT EXISTS notes_uid_id ON notes(uid,id)');
        // Requests per client IP for the public guest endpoints (see limit()).
        $this->db->query('CREATE TABLE IF NOT EXISTS hits(k TEXT NOT NULL,t INTEGER NOT NULL)');
        $this->db->query('CREATE INDEX IF NOT EXISTS hits_k_t ON hits(k,t)');
        // Photos for the guest showcase and the rooms (base64 text; served by GET /public/media/{id}).
        $this->db->query('CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,mime TEXT NOT NULL,b64 TEXT NOT NULL,t INTEGER NOT NULL)');
        $this->ensureRev();

        $schema = (int)($this->one("SELECT v FROM kv WHERE k='schema'")['v'] ?? 0);
        // Usernames and the notes "act" flag came after schema v2, so their migrations are checked on their own.
        if ($schema < self::SCHEMA || $this->needsUsernames() || !in_array('act', array_column($this->all('PRAGMA table_info(notes)'), 'name'), true)
            || !in_array('created', array_column($this->all('PRAGMA table_info(users)'), 'name'), true)) {
            $this->migrateTables();
        }

        $settings = $this->kvGet('settings');
        if (!$settings) {
            $this->kvSet('settings', [
                'name' => 'Tuluyan Inn', 'cur' => '₱', 'cin' => '14:00', 'cout' => '11:00',
                'email' => 'hello@tuluyaninn.ph', 'phone' => '+63 2 8123 4567', 'online' => true,
            ]);
        } elseif (!array_key_exists('online', $settings)) {
            // Settings saved before the guest website existed: online reservations start switched on.
            $settings['online'] = true;
            $this->kvSet('settings', $settings);
        }
        if (!$this->one('SELECT id FROM users LIMIT 1')) {
            $this->createInitialUsers();
        }
        if (!$this->one('SELECT id FROM docs LIMIT 1') && getenv('DEMO') !== 'false') {
            $this->seedDemo();
        }

        if ($schema < self::SCHEMA) {
            $this->migrateDocs();
            $this->db->query("INSERT INTO kv(k,v) VALUES('schema',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", [(string)self::SCHEMA]);
        }
    }

    /** Adds the v2 columns to databases created by the first version. */
    private function migrateTables(): void
    {
        $userCols = array_column($this->all('PRAGMA table_info(users)'), 'name');
        if (!in_array('phone', $userCols, true)) {
            $this->db->query("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
        }
        if (!in_array('theme', $userCols, true)) {
            $this->db->query("ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'system'");
        }
        // Appearance settings saved per account: compact view and text size.
        if (!in_array('density', $userCols, true)) {
            $this->db->query("ALTER TABLE users ADD COLUMN density TEXT NOT NULL DEFAULT 'default'");
        }
        if (!in_array('textsize', $userCols, true)) {
            $this->db->query("ALTER TABLE users ADD COLUMN textsize TEXT NOT NULL DEFAULT 'normal'");
        }
        // Profile picture (small JPEG/PNG data URL, '' = initials) and the date the account was created.
        if (!in_array('avatar', $userCols, true)) {
            $this->db->query("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''");
        }
        if (!in_array('created', $userCols, true)) {
            $this->db->query("ALTER TABLE users ADD COLUMN created TEXT NOT NULL DEFAULT ''");
            // Older accounts: the first log line with their name is the best guess, else now.
            $this->db->query("UPDATE users SET created = COALESCE((SELECT MIN(t) FROM logs WHERE logs.u = users.name), ?) WHERE created = ''", [gmdate('c')]);
        }
        $noteCols = array_column($this->all('PRAGMA table_info(notes)'), 'name');
        if (!in_array('act', $noteCols, true)) {
            // act = 1: the notice asks the receiver to do something (bell tab "Needs action"); 0 = just an update.
            $this->db->query('ALTER TABLE notes ADD COLUMN act INTEGER NOT NULL DEFAULT 0');
            $this->db->query("UPDATE notes SET act = 1 WHERE type IN ('security','inquiry')
                OR (type = 'reservation' AND msg LIKE 'New online reservation%' AND uid IN (SELECT id FROM users WHERE role = 'admin'))
                OR (type = 'billing' AND msg LIKE '%checked out with an unpaid balance%')
                OR (type = 'allocation' AND msg LIKE 'New arrival:%')
                OR (type = 'maint' AND msg LIKE '% reported a %')");
        }
        $logCols = array_column($this->all('PRAGMA table_info(logs)'), 'name');
        if (!in_array('r', $logCols, true)) {
            $this->db->query("ALTER TABLE logs ADD COLUMN r TEXT NOT NULL DEFAULT ''");
            // Old log rows: fill the role from the account with the same name when possible.
            $this->db->query("UPDATE logs SET r = COALESCE((SELECT role FROM users WHERE users.name = logs.u LIMIT 1), CASE WHEN u = 'System' THEN 'system' ELSE '' END)");
        }
        if (!in_array('username', $userCols, true)) {
            $this->db->query("ALTER TABLE users ADD COLUMN username TEXT NOT NULL DEFAULT ''");
        }
        $this->backfillUsernames();
        $this->db->query('CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username)');
    }

    /** True when the username column or index is missing, or an account still has no username. */
    private function needsUsernames(): bool
    {
        if (!in_array('username', array_column($this->all('PRAGMA table_info(users)'), 'name'), true)) return true;
        if (!$this->one("SELECT name FROM sqlite_master WHERE type='index' AND name='users_username'")) return true;
        return (bool)$this->one("SELECT id FROM users WHERE username='' LIMIT 1");
    }

    /**
     * Gives every account without a username one made from its email
     * (amy@tuluyaninn.ph -> amy). Oldest accounts first, so they keep the
     * plain name; later clashes get 2, 3, ... appended.
     */
    private function backfillUsernames(): void
    {
        $missing = $this->all("SELECT id,email FROM users WHERE username='' ORDER BY rowid");
        if (!$missing) return;
        $taken = [];
        foreach ($this->all("SELECT username FROM users WHERE username<>''") as $row) {
            $taken[$row['username']] = true;
        }
        $this->tx(function () use ($missing, &$taken) {
            foreach ($missing as $row) {
                $name = $this->usernameFromEmail((string)$row['email'], $taken);
                $taken[$name] = true;
                $this->db->query('UPDATE users SET username=? WHERE id=?', [$name, $row['id']]);
            }
        });
    }

    /** A valid, unused username from the local part of an email. */
    private function usernameFromEmail(string $email, array $taken): string
    {
        $s = preg_replace('/[^a-z0-9._-]/', '', strtolower(strstr($email, '@', true) ?: $email));
        // A username starts with a letter or digit and does not end with a dot.
        $s = rtrim(ltrim($s, '._-'), '.');
        $s = rtrim(substr($s, 0, 30), '.');
        if ($s === '') $s = 'user';
        // Padded after cutting to 30, so even a local part like "a......" still gives 3+ characters.
        if (strlen($s) < 3) $s .= substr('123', 0, 3 - strlen($s));
        $name = $s;
        for ($n = 2; isset($taken[$name]); $n++) {
            $name = substr($s, 0, 30 - strlen((string)$n)) . $n;
        }
        return $name;
    }

    /** Fills the v2 fields of every stored record (idempotent). */
    private function migrateDocs(): void
    {
        $data = [];
        foreach ($this->cols as $c) {
            $data[$c] = $this->list($c);
        }
        $upgraded = $this->upgradeCollections($data);
        $this->tx(function () use ($data, $upgraded) {
            foreach ($this->cols as $c) {
                foreach ($upgraded[$c] as $i => $doc) {
                    if ($doc != $data[$c][$i]) {
                        $this->set($c, $doc['id'], $doc);
                    }
                }
            }
        });
    }

    /**
     * Brings v1 records up to v2: missing fields become '' (0 for numbers),
     * stays and bills get the tenant id, maintenance rooms become room ids,
     * announcements get an audience.
     */
    private function upgradeCollections(array $data): array
    {
        $tenantByName = [];
        foreach ($data['tenants'] ?? [] as $t) {
            $tenantByName[(string)($t['name'] ?? '')] ??= $t['id'];
        }
        $roomIds = [];
        $roomByName = [];
        foreach ($data['rooms'] ?? [] as $r) {
            $roomIds[$r['id']] = true;
            $roomByName[(string)($r['name'] ?? '')] ??= $r['id'];
        }

        foreach ($this->cols as $c) {
            $docs = $data[$c] ?? [];
            foreach ($docs as $i => $doc) {
                foreach ($this->fields[$c] as $f) {
                    if (!array_key_exists($f, $doc) || $doc[$f] === null) {
                        $doc[$f] = in_array($f, $this->numeric, true) ? 0 : '';
                    }
                }
                switch ($c) {
                    case 'rooms':
                        if ($doc['status'] === '') $doc['status'] = 'Available';
                        break;
                    case 'allocs':
                    case 'bills':
                        if ($doc['tid'] === '' && isset($tenantByName[(string)$doc['tenant']])) {
                            $doc['tid'] = $tenantByName[(string)$doc['tenant']];
                        }
                        if ($c === 'bills' && $doc['status'] === '') $doc['status'] = 'Unpaid';
                        // v1 had no payment date; the charge date is the best guess for old paid bills.
                        if ($c === 'bills' && $doc['status'] === 'Paid' && $doc['paid_at'] === '') {
                            $doc['paid_at'] = (string)$doc['date'];
                        }
                        break;
                    case 'maint':
                        $room = (string)$doc['room'];
                        if (!isset($roomIds[$room]) && isset($roomByName[$room])) {
                            $doc['room'] = $roomByName[$room];
                        }
                        if ($doc['status'] === '') $doc['status'] = 'Open';
                        if ($doc['priority'] === '') $doc['priority'] = 'Medium';
                        break;
                    case 'ann':
                        if ($doc['aud'] === '') $doc['aud'] = 'All';
                        break;
                    case 'res':
                        if ($doc['status'] === '') $doc['status'] = 'Pending';
                        break;
                }
                $docs[$i] = $doc;
            }
            $data[$c] = $docs;
        }
        return $data;
    }

    private function createInitialUsers(): void
    {
        if (getenv('DEMO') === 'false') {
            $email = (string)getenv('ADMIN_EMAIL');
            $pw = (string)getenv('ADMIN_PASSWORD');
            $username = strtolower(trim((string)(getenv('ADMIN_USERNAME') ?: 'admin')));
            if (!$email || !$pw) {
                throw new \RuntimeException('Set ADMIN_EMAIL and ADMIN_PASSWORD when DEMO=false.');
            }
            if (!$this->usernameOk($username)) {
                throw new \RuntimeException('ADMIN_USERNAME must be 3-30 characters: a-z, 0-9, . _ - (starting with a letter or digit).');
            }
            $this->addUser('Administrator', $email, $username, 'admin', $pw);
        } else {
            $this->addUser('Admin Amy', 'amy@tuluyaninn.ph', 'amy', 'admin', 'Admin@123', '+63 917 100 0001');
            $this->addUser('Eddie Reyes', 'eddie@tuluyaninn.ph', 'eddie', 'employee', 'Staff@123', '+63 917 100 0002');
            // Guests have no accounts: they reserve on the public guest page.
        }
        $this->log('System', 'Database initialised', 'system');
    }

    private function seedDemo(): void
    {
        $eddieId = $this->one("SELECT id FROM users WHERE email='eddie@tuluyaninn.ph'")['id'] ?? '';
        $staff = 'Eddie Reyes';
        $admin = 'Admin Amy';

        $this->tx(function () use ($eddieId, $staff, $admin) {
            foreach ($this->cols as $c) {
                $this->db->query('DELETE FROM docs WHERE col=?', [$c]);
            }

            $rooms = [
                'R1' => ['name' => 'Deluxe Mixed Room', 'beds' => 4, 'rate' => 850, 'mrate' => 18000, 'desc' => '4-bed mixed dorm, A/C, personal lockers and reading lights.', 'status' => 'Occupied'],
                'R2' => ['name' => 'Comfort Mixed Room', 'beds' => 4, 'rate' => 650, 'mrate' => 14000, 'desc' => '4-bed mixed dorm with fan, shared bath and lockers.', 'status' => 'Available'],
                'R3' => ['name' => 'Private Room', 'beds' => 2, 'rate' => 1400, 'mrate' => 30000, 'desc' => 'Private double room with ensuite bath and A/C.', 'status' => 'Occupied'],
            ];
            foreach ($rooms as $id => $room) {
                $this->put('rooms', $id, $room);
            }

            $people = [
                ['Sarah Johnson', 'United States'], ['Ahmed Al-Rashid', 'UAE'], ['Maria Garcia', 'Spain'],
                ['David Chen', 'China'], ['Elena Popov', 'Russia'], ['Carlos Rodriguez', 'Mexico'],
                ['Hiroshi Yamamoto', 'Japan'], ['Priya Sharma', 'India'],
            ];
            foreach ($people as $i => [$name, $country]) {
                $this->put('tenants', 'T' . $i, [
                    'name' => $name, 'phone' => '+63 917 000 ' . (1000 + $i), 'country' => $country,
                    'email' => strtolower(strtok($name, ' ')) . '@email.com',
                ]);
            }

            // [tenant index, room, bed, in offset, out offset, status, payment method or null]
            $stays = [
                [1, 'R2', 'A', 0, 2, 'Reserved', null],
                [4, 'R1', 'B', 0, 3, 'Reserved', null],
                [5, 'R2', 'B', 0, 1, 'Reserved', null],
                [0, 'R1', 'A', -2, 1, 'Checked In', 'Cash'],
                [3, 'R1', 'C', -1, 2, 'Checked In', null],
                [2, 'R3', 'A', -1, 1, 'Checked In', 'GCash'],
                [7, 'R2', 'C', -6, -3, 'Checked Out', 'Cash'],
                [6, 'R3', 'A', -40, -35, 'Checked Out', 'GCash'],
                [0, 'R2', 'D', -75, -70, 'Checked Out', 'Cash'],
                [2, 'R1', 'D', -110, -80, 'Checked Out', 'GCash'],
            ];
            foreach ($stays as $i => [$t, $roomId, $bed, $a, $b, $status, $method]) {
                $tenant = $people[$t][0];
                $in = $this->day($a);
                $out = $this->day($b);
                $room = array_merge($rooms[$roomId], ['id' => $roomId]);
                $checkedIn = $status !== 'Reserved';
                $checkedOut = $status === 'Checked Out';
                $this->put('allocs', 'A' . $i, [
                    'tenant' => $tenant, 'tid' => 'T' . $t, 'room' => $roomId, 'bed' => $bed,
                    'in' => $in, 'out' => $out, 'status' => $status,
                    'cin_at' => $checkedIn ? $in . ' 14:10' : '', 'cin_by' => $checkedIn ? $staff : '',
                    'cout_at' => $checkedOut ? $out . ' 10:45' : '', 'cout_by' => $checkedOut ? $staff : '',
                ]);
                $paidAt = $checkedOut ? $out : $in;
                $this->put('bills', 'B' . $i, [
                    'tenant' => $tenant, 'tid' => 'T' . $t, 'alloc' => 'A' . $i, 'room' => $roomId, 'bed' => $bed,
                    'desc' => $this->stayDesc($room, $in, $out, $bed),
                    'amt' => $this->stayAmount($room, $in, $out),
                    'status' => $method ? 'Paid' : 'Unpaid',
                    'date' => $status === 'Reserved' ? $this->day(0) : $in,
                    'paid_at' => $method ? $paidAt : '',
                    'method' => $method ?? '',
                    'refno' => $method === 'GCash' ? '50123456' . str_pad((string)(1000 + $i * 37), 5, '0', STR_PAD_LEFT) : '',
                    'recv_by' => $method ? $admin : '',
                ]);
            }

            $maint = [
                'M1' => ['R1', 'Bunk ladder loose on bed B', 'Medium', 'Open', -1, 'Bed / furniture', 'B'],
                'M2' => ['R3', 'Aircon dripping water', 'High', 'In Progress', -3, 'Aircon', ''],
                'M3' => ['R2', 'Shower drain clogged', 'Low', 'Resolved', -8, 'Plumbing', ''],
            ];
            foreach ($maint as $id => [$room, $issue, $priority, $status, $d, $type, $bed]) {
                $resolved = $status === 'Resolved';
                $this->put('maint', $id, [
                    'room' => $room, 'bed' => $bed, 'type' => $type, 'issue' => $issue, 'priority' => $priority, 'status' => $status,
                    'date' => $this->day($d), 'at' => $this->day($d) . ' 09:15', 'by' => $staff, 'by_id' => $eddieId,
                    'resolved_at' => $resolved ? $this->day($d + 1) . ' 15:20' : '',
                    'resolved_by' => $resolved ? $staff : '',
                ]);
            }

            $this->put('ann', 'N1', ['title' => 'Water interruption Friday', 'body' => 'Water will be off 9am–12nn for tank cleaning. Please plan ahead.', 'date' => $this->day(-1), 'aud' => 'All', 'by' => $admin]);
            $this->put('ann', 'N2', ['title' => 'Staff meeting on Monday', 'body' => 'All staff: short meeting at 8:00 am at the front desk about the new check-in flow.', 'date' => $this->day(-2), 'aud' => 'Staff', 'by' => $admin]);
            $this->put('ann', 'N3', ['title' => 'Quiet hours reminder', 'body' => 'Quiet hours are 10pm–7am in all dorms.', 'date' => $this->day(-5), 'aud' => 'Tenants', 'by' => $admin]);

            $this->put('inq', 'Q1', ['name' => 'Zara Khan', 'contact' => 'zara@email.com', 'msg' => 'Do you offer monthly rates for long stays?', 'date' => $this->day(-1)]);

            $this->put('res', 'TI-731204', ['ref' => 'TI-731204', 'owner' => '', 'name' => 'Lucas Oliveira', 'contact' => 'lucas@email.com', 'room' => 'R3', 'date' => $this->day(4), 'status' => 'Pending', 'decided_by' => '']);
            $this->put('res', 'TI-482913', ['ref' => 'TI-482913', 'owner' => '', 'name' => 'Isabella Silva', 'contact' => '+63 918 555 0101', 'room' => 'R1', 'date' => $this->day(2), 'status' => 'Pending', 'decided_by' => '']);
        });
    }

    // ------------------------------------------------------------------
    // Auth and own account
    // ------------------------------------------------------------------

    private function login(array $b): array
    {
        $this->checkAuthLimit();
        // Staff sign in with a username or an email ('email' is the old field name).
        $u = $this->findLogin($this->text($b['login'] ?? $b['email'] ?? ''));
        // The lock belongs to the account row, so switching between username and email does not reset it.
        if ($u && (int)$u['lock_until'] > time()) {
            $this->fail(429, 'Too many failed attempts. Try again in ' . ceil(((int)$u['lock_until'] - time()) / 60) . ' min.');
        }

        $pw = $this->text($b['password'] ?? '');
        if (!$u) {
            // Same bcrypt work as a real check, so the response time does not reveal which usernames exist.
            password_hash($pw, PASSWORD_DEFAULT);
        }
        $ok = $u && password_verify($pw, $u['hash']);
        // Old guest (tenant) accounts are refused, but only after a correct password,
        // so this answer never tells anyone whether a guessed password was right.
        if ($ok && $u['role'] === 'tenant') {
            $this->log($u['name'], 'Sign-in refused: guest accounts are no longer used', 'tenant');
            $this->fail(403, self::NO_GUEST_ACCOUNTS);
        }
        if ($ok && (int)$u['active'] === 1) {
            $this->db->query('UPDATE users SET fails=0,lock_until=0 WHERE id=?', [$u['id']]);
            $this->log($u['name'], 'Signed in', $u['role']);
            return ['token' => $this->token($u['id']), 'user' => $this->publicUser($u)];
        }

        if ($u && !$ok) {
            $fails = (int)$u['fails'] + 1;
            $L = $this->limits();
            $locked = $fails >= $L['lockTries'];
            $this->db->query('UPDATE users SET fails=?,lock_until=? WHERE id=?', [$locked ? 0 : $fails, $locked ? time() + 60 * $L['lockMinutes'] : 0, $u['id']]);
            $this->log($u['name'], 'Failed sign-in (' . $fails . ')', $u['role']);
            if ($locked) {
                $mins = $L['lockMinutes'] . ' minute' . ($L['lockMinutes'] === 1 ? '' : 's');
                $this->log($u['name'], 'Account locked for ' . $mins . ' after ' . $fails . ' failed sign-ins', $u['role']);
                $this->notify(['admin'], 'security', $u['name'] . "'s account was locked after " . $fails . ' failed sign-ins', 'logs', [], ['admin']);
            }
        }
        $this->fail(401, $ok ? 'This account is disabled. Contact the administrator.' : 'Invalid username or password.');
    }

    /** The account for a username or (when it contains "@") an email, case-insensitive. */
    private function findLogin(string $login): ?array
    {
        $login = strtolower(trim($login));
        if ($login === '') return null;
        return str_contains($login, '@')
            ? $this->one('SELECT * FROM users WHERE email=?', [$login])
            : $this->one('SELECT * FROM users WHERE username=?', [$login]);
    }

    /**
     * "Forgot password": tells the administrators, who reset the password in
     * User Management. The answer is always the same, so nobody can use it to
     * find out which accounts exist.
     */
    private function forgot(array $b): array
    {
        $login = $this->str($this->text($b['login'] ?? $b['email'] ?? ''), 120);
        if ($login === '') $this->fail(400, 'Enter your username or email');
        $this->limit('forgot', 5, 600);

        $u = $this->findLogin($login);
        $real = $u && (int)$u['active'] === 1 && in_array($u['role'], self::STAFF, true);
        // At most one request per account every 10 minutes (no IP in the key, unlike limit()).
        // Unknown logins go through the same steps under a made-up key, so known and unknown
        // accounts cost the same and cannot be told apart by timing.
        $k = 'forgot-user|' . ($real ? $u['id'] : '?' . sha1(strtolower($login)));
        $now = time();
        if (!$this->one('SELECT t FROM hits WHERE k=? AND t>=? LIMIT 1', [$k, $now - 600])) {
            $this->tx(function () use ($k, $now, $real, $u) {
                $this->db->query('INSERT INTO hits(k,t) VALUES(?,?)', [$k, $now]);
                if (!$real) return;
                $this->log($u['name'], 'Asked for a password reset (forgot password)', $u['role']);
                // The requester is left out, so an admin who forgot theirs tells the other admins.
                $this->notify(['admin'], 'security', $u['name'] . ' (@' . $u['username'] . ') forgot their password and asked for a reset', 'users', [$u['id']], ['admin']);
            });
        }
        return ['ok' => true];
    }

    private function profile(array $b): array
    {
        $u = $this->requireUser();
        $name = $this->str($b['name'] ?? $u['name'], 80);
        if (!$name) $this->fail(400, 'Please enter your name');
        $phone = array_key_exists('phone', $b) ? $this->str($b['phone'], 40) : (string)$u['phone'];
        $theme = array_key_exists('theme', $b) ? (string)$b['theme'] : (string)$u['theme'];
        if (!in_array($theme, ['system', 'light', 'dark'], true)) $this->fail(400, 'Invalid theme');
        $density = array_key_exists('density', $b) ? (string)$b['density'] : (string)($u['density'] ?? 'default');
        if (!in_array($density, ['default', 'compact'], true)) $this->fail(400, 'Invalid view');
        $textsize = array_key_exists('textsize', $b) ? (string)$b['textsize'] : (string)($u['textsize'] ?? 'normal');
        if (!in_array($textsize, ['normal', 'large', 'xl'], true)) $this->fail(400, 'Invalid text size');

        $avatar = array_key_exists('avatar', $b) ? (string)$b['avatar'] : (string)($u['avatar'] ?? '');
        if ($avatar !== '' && (strlen($avatar) > 200000 || !preg_match('#^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$#', $avatar))) {
            $this->fail(400, 'Choose a JPG, PNG or WebP picture');
        }

        $this->db->query('UPDATE users SET name=?,phone=?,theme=?,density=?,textsize=?,avatar=? WHERE id=?', [$name, $phone, $theme, $density, $textsize, $avatar, $u['id']]);
        $changes = [];
        if ($name !== $u['name']) $changes[] = 'name';
        if ($phone !== (string)$u['phone']) $changes[] = 'phone';
        if ($theme !== (string)$u['theme']) $changes[] = 'appearance (' . $theme . ')';
        if ($density !== (string)($u['density'] ?? 'default')) $changes[] = 'view (' . $density . ')';
        if ($textsize !== (string)($u['textsize'] ?? 'normal')) $changes[] = 'text size (' . $textsize . ')';
        if ($avatar !== (string)($u['avatar'] ?? '')) $changes[] = $avatar === '' ? 'removed picture' : 'picture';
        if ($changes) $this->log($name, 'Updated own profile: ' . implode(', ', $changes));
        return $this->publicUser($this->one('SELECT * FROM users WHERE id=?', [$u['id']]));
    }

    private function password(array $b): array
    {
        $u = $this->requireUser();
        if (!password_verify((string)($b['current'] ?? ''), $u['hash'])) $this->fail(400, 'Current password is incorrect');
        $pw = (string)($b['password'] ?? '');
        if (!$this->pwOk($pw)) $this->fail(400, 'New password needs 8+ characters with a letter and a number');
        $this->db->query('UPDATE users SET hash=?,salt=? WHERE id=?', [password_hash($pw, PASSWORD_DEFAULT), bin2hex(random_bytes(16)), $u['id']]);
        $this->log($u['name'], 'Changed own password');
        return ['ok' => true];
    }

    // ------------------------------------------------------------------
    // GET /data
    // ------------------------------------------------------------------

    private function data(): array
    {
        // Only staff can be signed in (guests use the public endpoints).
        $u = $this->requireRole(self::STAFF);
        $isAdmin = $u['role'] === 'admin';
        // The change number before reading: a change made while this runs makes the next /sync differ, so it is never missed.
        $rev = $this->rev();

        $allocs = $this->list('allocs');
        $bills = $this->list('bills');
        $due = $this->dueByTenant($bills);

        $d = [
            'rooms'   => $this->roomsWithBeds($allocs),
            'tenants' => $this->list('tenants'),
            'allocs'  => array_map(function ($a) use ($due) {
                $a['due'] = $due[$a['tid'] ?? ''] ?? 0;
                return $a;
            }, $allocs),
            // Both staff roles see bills: the employee records payments at the front desk.
            'bills'   => $bills,
            'maint'   => $this->list('maint'),
            'ann'     => $this->announcements(),
            'res'     => $this->list('res'),
            'inq'     => $this->list('inq'),
            'creq'    => $this->list('creq'),
        ];

        $d['settings'] = $this->kvGet('settings');
        $d['showcase'] = $this->showcase();
        // Thresholds, and the ids that are past them right now (the pages tag these as overdue).
        $d['limits'] = $this->limits($d['settings'] ?? []);
        $d['late'] = $this->overdueSweep($d['limits'], $bills, $d['res'], $d['maint'], $d['inq']);

        $d['users'] = [];
        $d['logs'] = [];
        if ($isAdmin) {
            // last = time of the latest "Signed in" log line with this name ('' = never).
            foreach ($this->all("SELECT id,name,username,email,role,active,lock_until,phone,avatar,created,
                    (SELECT MAX(t) FROM logs WHERE logs.u = users.name AND logs.m = 'Signed in') AS last
                    FROM users ORDER BY rowid") as $x) {
                $d['users'][] = [
                    'id' => $x['id'], 'name' => $x['name'], 'username' => $x['username'], 'email' => $x['email'], 'role' => $x['role'],
                    'active' => (bool)$x['active'], 'lock' => (int)$x['lock_until'] * 1000, 'phone' => (string)$x['phone'],
                    'avatar' => (string)$x['avatar'], 'created' => (string)$x['created'], 'last' => (string)($x['last'] ?? ''),
                ];
            }
            $d['logs'] = $this->all('SELECT id,t,u,r,m FROM logs ORDER BY id DESC LIMIT 500');
        }

        $d['notes'] = array_map(fn($n) => [
            'id' => (int)$n['id'], 't' => $n['t'], 'type' => $n['type'], 'msg' => $n['msg'],
            'page' => $n['page'], 'read' => (bool)$n['read'], 'act' => (bool)$n['act'],
        ], $this->all('SELECT id,t,type,msg,page,read,act FROM notes WHERE uid=? ORDER BY id DESC LIMIT 50', [$u['id']]));
        $d['unread'] = $this->unreadCount($u['id']);
        $d['me'] = $this->publicUser($u);
        $d['rev'] = $rev;
        return $d;
    }

    // ------------------------------------------------------------------
    // Real-time updates
    // ------------------------------------------------------------------

    /**
     * A change counter in the database: rev.n goes up by one on every insert, update or delete in the tables the
     * screens show (SQLite triggers, so no code path can forget it). The screens compare it every few seconds and
     * download the data only when it changed.
     */
    private function ensureRev(): void
    {
        $want = count(self::REV_TABLES) * 3;
        $have = (int)($this->one("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='trigger' AND name LIKE 'rev_%'")['n'] ?? 0);
        if ($have === $want) return;
        $this->db->query('CREATE TABLE IF NOT EXISTS rev(id INTEGER PRIMARY KEY CHECK(id = 1), n INTEGER NOT NULL)');
        $this->db->query('INSERT OR IGNORE INTO rev(id,n) VALUES(1,0)');
        foreach (self::REV_TABLES as $t) {
            foreach (['INSERT' => 'i', 'UPDATE' => 'u', 'DELETE' => 'd'] as $event => $x) {
                $this->db->simpleQuery("CREATE TRIGGER IF NOT EXISTS rev_{$t}_{$x} AFTER {$event} ON {$t} BEGIN UPDATE rev SET n = n + 1 WHERE id = 1; END");
            }
        }
    }

    private function rev(): int
    {
        return (int)($this->one('SELECT n FROM rev WHERE id=1')['n'] ?? 0);
    }

    /** GET /sync — the change number only (signed-in staff). No start-up work and nothing is written. */
    private function sync()
    {
        $h = $this->request->getHeaderLine('Authorization');
        if (!preg_match('/^Bearer\s+(.+)$/i', $h, $m) || !$this->verifyToken($m[1])) {
            return $this->response->setJSON(['error' => 'Please sign in'])->setStatusCode(401)->noCache();
        }
        try {
            $n = $this->rev();
        } catch (Throwable $e) {
            // A database from before this change: set it up once, then answer.
            $this->initialize();
            $n = $this->rev();
        }
        return $this->response->setJSON(['rev' => $n])->setStatusCode(200)->noCache();
    }

    /** Gzips a large JSON reply when the browser accepts it (the full data is mostly repeated text). */
    private function compressed($res)
    {
        $body = (string)$res->getBody();
        if (strlen($body) < 2048 || !function_exists('gzencode') || $res->hasHeader('Content-Encoding')
            || stripos($this->request->getHeaderLine('Accept-Encoding'), 'gzip') === false || ini_get('zlib.output_compression')) {
            return $res;
        }
        return $res->setBody(gzencode($body, 6))->setHeader('Content-Encoding', 'gzip')->setHeader('Vary', 'Accept-Encoding');
    }

    // ------------------------------------------------------------------
    // Collections
    // ------------------------------------------------------------------

    private function collection(string $m, array $p, array $b): array
    {
        $c = $p[0];
        $id = $p[1] ?? null;
        $action = $p[2] ?? null;
        $this->requireUser();
        if (count($p) > 3 || $id === '') $this->fail(404, 'Not found');

        if ($action !== null) {
            if ($m === 'POST' && $c === 'allocs' && in_array($action, ['checkin', 'checkout', 'cancel', 'noshow', 'late', 'arrived'], true)) {
                return $this->allocAction($id, $action, $b);
            }
            if ($m === 'POST' && $c === 'bills' && $action === 'pay') {
                return $this->payBill($id, $b);
            }
            $this->fail(404, 'Not found');
        }

        // One payment for several bills of the same guest.
        if ($m === 'POST' && $c === 'bills' && $id === 'pay') return $this->payBills($b);

        if ($id === null) {
            if ($m !== 'POST') $this->fail(404, 'Not found');
            return match ($c) {
                'rooms'   => $this->createRoom($b),
                'tenants' => $this->createTenant($b),
                'allocs'  => $this->createAlloc($b),
                'bills'   => $this->createBill($b),
                'maint'   => $this->createMaint($b),
                'ann'     => $this->createAnn($b),
                // Staff send walk-in requests here; guests reserve through POST /public/res.
                'res'     => $this->createWalkin($b),
                'creq'    => $this->createChargeReq($b),
                // Guests send inquiries through POST /public/inq.
                'inq'     => $this->fail(404, 'Not found'),
            };
        }

        if ($m === 'PUT') {
            return match ($c) {
                'rooms'   => $this->updateRoom($id, $b),
                'tenants' => $this->updateTenant($id, $b),
                'allocs'  => $this->refuseAllocEdit(),
                'bills'   => $this->updateBill($id, $b),
                'maint'   => $this->updateMaint($id, $b),
                'ann'     => $this->updateAnn($id, $b),
                'res'     => $this->decideReservation($id, $b),
                'inq'     => $this->answerInquiry($id, $b),
                'creq'    => $this->decideChargeReq($id, $b),
            };
        }

        if ($m === 'DELETE') {
            return match ($c) {
                'rooms'   => $this->deleteRoom($id),
                'tenants' => $this->deleteTenant($id),
                'allocs'  => $this->deleteAlloc($id),
                'maint'   => $this->deleteMaint($id),
                'creq'    => $this->deleteChargeReq($id),
                'inq'     => $id === 'spam' ? $this->deleteSpam() : $this->deleteSimple($c, $id),
                default   => $this->deleteSimple($c, $id),
            };
        }

        $this->fail(404, 'Not found');
    }

    // ----- Rooms -----

    private function createRoom(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $v = array_merge(['code' => '', 'mrate' => 0, 'desc' => '', 'status' => 'Available', 'photo' => '', 'photos' => [], 'amen' => [], 'rules' => '', 'bedtype' => '', 'size' => 0],
            $this->clean('rooms', $b, $this->fields['rooms']), $this->roomLists($b));
        $v['code'] = strtoupper(trim((string)$v['code']));
        $this->checkRoom($v);
        $id = $this->newId('rooms', $b, 'R');
        $this->put('rooms', $id, $v);
        $this->log($u['name'], 'Added room ' . $v['name'] . ' (' . $v['beds'] . ' beds, ' . $this->money($v['rate']) . '/night)');
        $this->notify(['employee'], 'room', $u['name'] . ' added a new room: ' . $v['name'] . ' (' . $v['beds'] . ' beds)', 'rooms');
        return array_merge($v, ['id' => $id]);
    }

    private function updateRoom(string $id, array $b): array
    {
        $u = $this->requireRole(self::STAFF);
        $old = $this->mustGet('rooms', $id);
        $clean = $this->clean('rooms', $b, $this->fields['rooms']);
        $lists = $this->roomLists($b);
        if ($u['role'] !== 'admin') {
            $this->refuseOtherChanges($old, $clean, ['status'], 'Employees can only change the room status');
            if ($lists) $this->fail(403, 'Employees can only change the room status');
            // Only the admin closes a room for repairs or puts a closed room back in service.
            if (array_key_exists('status', $clean) && $clean['status'] !== $old['status']
                && ($clean['status'] === 'Maintenance' || $old['status'] === 'Maintenance')) {
                $this->fail(403, 'Only the admin can close a room or put it back in service');
            }
        }
        // Only a cover photo sent (older screens): it becomes the first photo.
        if (array_key_exists('photo', $clean) && !array_key_exists('photos', $lists)) {
            $rest = array_values(array_diff($this->roomPhotos($old), [$clean['photo']]));
            $lists['photos'] = $clean['photo'] === '' ? [] : array_slice(array_merge([$clean['photo']], $rest), 0, 6);
        }
        $v = array_merge($old, $clean, $lists);
        unset($v['id'], $v['free'], $v['guests']);
        $v['code'] = strtoupper(trim((string)($v['code'] ?? '')));
        $this->checkRoom($v, $id);
        if ((int)$v['beds'] < (int)$old['beds']) {
            // Highest unit that still has a reserved or checked-in stay (e.g. C → at least 3 units).
            $need = 0;
            foreach ($this->activeStays($id) as $a) {
                foreach (explode(',', (string)$a['bed']) as $l) $need = max($need, ord(strtoupper(trim($l))) - 64);
            }
            if ((int)$v['beds'] < $need) {
                $this->fail(400, 'This room needs at least ' . $need . ' units: ' . $this->unitCode($v, chr(64 + $need)) . ' has a reserved or checked-in stay');
            }
        }
        $this->set('rooms', $id, $v);

        $changes = [];
        if ($v['name'] !== $old['name']) $changes[] = 'name ' . $old['name'] . ' → ' . $v['name'];
        if ((int)$v['beds'] !== (int)$old['beds']) $changes[] = 'beds ' . $old['beds'] . ' → ' . $v['beds'];
        if ((float)$v['rate'] != (float)$old['rate']) $changes[] = 'nightly rate ' . $this->money($old['rate']) . ' → ' . $this->money($v['rate']);
        if ((float)$v['mrate'] != (float)($old['mrate'] ?? 0)) $changes[] = 'monthly rate ' . $this->money($old['mrate'] ?? 0) . ' → ' . $this->money($v['mrate']);
        $statusChanged = $v['status'] !== $old['status'];
        if ($statusChanged) $changes[] = 'status ' . $old['status'] . ' → ' . $v['status'];
        if ($v['desc'] !== ($old['desc'] ?? '')) $changes[] = 'description';
        if ($this->roomPhotos($v) !== $this->roomPhotos($old)) {
            $changes[] = 'photos';
            $this->pruneMedia();
        }
        if (($v['amen'] ?? []) !== ($old['amen'] ?? [])) $changes[] = 'amenities';
        if (($v['rules'] ?? '') !== ($old['rules'] ?? '')) $changes[] = 'house rules';

        if ($changes) {
            $this->log($u['name'], 'Updated room ' . $v['name'] . ': ' . implode(', ', $changes));
            $important = array_values(array_filter($changes, fn($x) => !in_array($x, ['description', 'photos', 'amenities', 'house rules'], true)));
            if ($u['role'] === 'admin' && $important) {
                $this->notify(['employee'], 'room', $u['name'] . ' updated ' . $v['name'] . ': ' . implode(', ', $important), 'rooms');
            } elseif ($statusChanged) {
                $this->notify(['admin'], 'room', $u['name'] . ' changed ' . $v['name'] . ' status: ' . $old['status'] . ' → ' . $v['status'], 'rooms');
            }
        }
        return array_merge($v, ['id' => $id]);
    }

    private function deleteRoom(string $id): array
    {
        $u = $this->requireRole(['admin']);
        $room = $this->mustGet('rooms', $id);
        if ($this->activeStays($id)) $this->fail(409, 'This room has active stays');
        $this->del('rooms', $id);
        $this->pruneMedia();
        $this->log($u['name'], 'Deleted room ' . $room['name']);
        $this->notify(['employee'], 'room', $u['name'] . ' removed the room ' . $room['name'], 'rooms');
        return ['ok' => true];
    }

    /** Photos (up to 6 ids, the first is the cover) and amenities sent for a room; only the keys in the body. */
    private function roomLists(array $b): array
    {
        $v = [];
        if (array_key_exists('photos', $b)) {
            if (!is_array($b['photos'])) $this->fail(400, 'Invalid photos');
            $ids = array_values(array_unique(array_map(fn($x) => $this->text($x), $b['photos'])));
            if (count($ids) > 6) $this->fail(400, 'Up to 6 photos per room');
            foreach ($ids as $id) {
                if (!preg_match('/^M[A-F0-9]{8}$/', $id) || !$this->mediaExists($id)) $this->fail(400, 'A photo was not found. Upload it again');
            }
            $v['photos'] = $ids;
            $v['photo'] = $ids[0] ?? '';
        }
        if (array_key_exists('amen', $b)) {
            if (!is_array($b['amen'])) $this->fail(400, 'Invalid amenities');
            $v['amen'] = array_values(array_intersect(self::AMENITIES, array_map(fn($x) => $this->text($x), $b['amen'])));
        }
        return $v;
    }

    /** A room's photos, first = cover (rooms saved before galleries only have "photo"). */
    private function roomPhotos(array $r): array
    {
        $p = is_array($r['photos'] ?? null) ? array_values(array_filter($r['photos'], 'is_string')) : [];
        if (!$p && ($r['photo'] ?? '') !== '') $p = [(string)$r['photo']];
        return $p;
    }

    private function checkRoom(array $v, string $selfId = ''): void
    {
        if (($v['photo'] ?? '') !== '' && !$this->mediaExists((string)$v['photo'])) $this->fail(400, 'That photo was not found. Upload it again');
        if (($v['name'] ?? '') === '') $this->fail(400, 'Please enter the room name');
        if (!isset($v['beds']) || (int)$v['beds'] < 1 || (int)$v['beds'] > 26 || (float)$v['beds'] != (int)$v['beds']) {
            $this->fail(400, 'A room needs 1 to 26 units');
        }
        if (!isset($v['rate']) || (float)$v['rate'] <= 0) $this->fail(400, 'Please enter the nightly rate');
        $code = strtoupper(trim((string)($v['code'] ?? '')));
        if ($code !== '' && !preg_match('/^[A-Z][A-Z0-9]{0,5}$/', $code)) $this->fail(400, 'The unit code is 1 to 6 letters or numbers, starting with a letter (e.g. DMR)');
        // Two rooms may not share a prefix, or DMR-001 would mean two places.
        $mine = $this->roomCode($v);
        foreach ($this->list('rooms') as $other) {
            if (($other['id'] ?? '') !== $selfId && $this->roomCode($other) === $mine) {
                $this->fail(409, 'The unit code ' . $mine . ' is already used by ' . $other['name'] . '. Enter a different unit code.');
            }
        }
    }

    /** A room's unit-code prefix: its own code, or the initials of its name ("Deluxe Mixed Room" → "DMR"). */
    private function roomCode(array $room): string
    {
        $code = strtoupper(trim((string)($room['code'] ?? '')));
        if ($code !== '') return $code;
        preg_match_all('/[A-Za-z0-9]+/', (string)($room['name'] ?? ''), $m);
        $ini = '';
        foreach ($m[0] as $w) $ini .= ctype_digit($w) ? $w : strtoupper($w[0]);
        return $ini !== '' ? substr($ini, 0, 6) : 'RM';
    }

    /** Unit code(s) for bed letter(s): ("DMR", "B") → "DMR-002"; "A,B" → "DMR-001, DMR-002". */
    private function unitCode(array $room, string $bed): string
    {
        $out = [];
        foreach (array_filter(array_map('trim', explode(',', $bed)), 'strlen') as $l) {
            $out[] = $this->roomCode($room) . '-' . str_pad((string)(ord(strtoupper($l)) - 64), 3, '0', STR_PAD_LEFT);
        }
        return implode(', ', $out);
    }

    /** "DMR-002 (Deluxe Mixed Room)" for messages; just the room name when no bed is given. */
    private function unitLabel(string $roomId, string $bed): string
    {
        $room = $this->get('rooms', $roomId);
        if (!$room) return $roomId . ($bed !== '' ? ' unit ' . $bed : '');
        return $bed !== '' ? $this->unitCode($room, $bed) . ' (' . $room['name'] . ')' : $room['name'];
    }

    // ----- Tenants -----

    private function createTenant(array $b): array
    {
        $u = $this->requireRole(self::STAFF);
        $v = array_merge(['phone' => '', 'country' => '', 'email' => ''], $this->clean('tenants', $b, $this->fields['tenants']));
        $this->checkTenant($v);
        $id = $this->newId('tenants', $b, 'T');
        $this->put('tenants', $id, $v);
        $this->log($u['name'], 'Added tenant ' . $v['name']);
        if ($u['role'] === 'employee') {
            $this->notify(['admin'], 'tenant', $u['name'] . ' added a tenant record: ' . $v['name'], 'tenants');
        }
        return array_merge($v, ['id' => $id]);
    }

    private function updateTenant(string $id, array $b): array
    {
        $u = $this->requireRole(self::STAFF);
        $old = $this->mustGet('tenants', $id);
        $v = array_merge($old, $this->clean('tenants', $b, $this->fields['tenants']));
        unset($v['id']);
        $this->checkTenant($v);

        $renamed = $v['name'] !== $old['name'];
        $this->tx(function () use ($id, $v, $renamed) {
            $this->set('tenants', $id, $v);
            if ($renamed) {
                foreach (['allocs', 'bills'] as $c) {
                    foreach ($this->list($c) as $doc) {
                        if (($doc['tid'] ?? '') === $id) {
                            $doc['tenant'] = $v['name'];
                            $this->set($c, $doc['id'], $doc);
                        }
                    }
                }
            }
        });

        $msg = $renamed ? 'Updated tenant ' . $old['name'] . ' (renamed to ' . $v['name'] . ')' : 'Updated tenant ' . $v['name'];
        $this->log($u['name'], $msg);
        if ($u['role'] === 'employee') {
            $this->notify(['admin'], 'tenant', $u['name'] . ' edited the tenant record of ' . $v['name'] . ($renamed ? ' (was ' . $old['name'] . ')' : ''), 'tenants');
        }
        return array_merge($v, ['id' => $id]);
    }

    private function deleteTenant(string $id): array
    {
        $u = $this->requireRole(['admin']);
        $t = $this->mustGet('tenants', $id);
        foreach ($this->list('allocs') as $a) {
            if (($a['tid'] ?? '') === $id && $this->isActive($a)) $this->fail(409, 'This tenant has an active stay');
        }
        if ($this->tenantDue($id) > 0) $this->fail(409, 'This tenant has an unpaid bill');
        $this->del('tenants', $id);
        $this->log($u['name'], 'Deleted tenant ' . $t['name']);
        $this->notify(['employee'], 'tenant', $u['name'] . ' deleted the tenant record of ' . $t['name'], 'tenants');
        return ['ok' => true];
    }

    private function checkTenant(array $v): void
    {
        if (($v['name'] ?? '') === '') $this->fail(400, 'Please enter the tenant name');
        if (($v['email'] ?? '') !== '' && !$this->emailOk($v['email'])) $this->fail(400, 'Enter a valid email or leave it blank');
    }

    // ----- Allocations -----

    private function refuseAllocEdit(): array
    {
        $this->requireRole(self::STAFF);
        $this->fail(405, 'Use check-in or check-out');
    }

    private function createAlloc(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $tenant = $this->get('tenants', (string)($b['tid'] ?? ''));
        if (!$tenant) $this->fail(400, 'Tenant not found');
        $room = $this->get('rooms', (string)($b['room'] ?? ''));
        if (!$room) $this->fail(400, 'Room not found');
        $in = (string)($b['in'] ?? '');
        $out = (string)($b['out'] ?? '');
        if (!$this->validDate($in) || !$this->validDate($out)) $this->fail(400, 'Enter valid check-in and check-out dates');
        if ($out <= $in) $this->fail(400, 'Check-out must be after check-in');
        $this->checkStayLength($in, $out);
        $bed = isset($b['bed']) && $b['bed'] !== '' && $b['bed'] !== null ? strtoupper((string)$b['bed']) : null;
        $sameGuest = ($b['sameGuest'] ?? false) === true;

        $alloc = $this->tx(function () use ($tenant, $room, $in, $out, $bed, $sameGuest) {
            // One guest, one unit per night, unless the admin confirms a second unit for them (e.g. family).
            $clash = $this->guestClash($tenant['id'], $in, $out);
            if ($clash && !$sameGuest) {
                $this->fail(409, $tenant['name'] . ' already has ' . $this->stayWhere($clash) . '. Confirm to give them another unit on the same nights.');
            }
            return $this->allocate($tenant, $room, $in, $out, $bed);
        });

        $where = $this->unitLabel($room['id'], (string)$alloc['bed']);
        $this->log($u['name'], 'Allocated ' . $tenant['name'] . ' to ' . $where . ' (' . $in . ' → ' . $out . ')');
        $this->notify(['employee'], 'allocation', 'New arrival: ' . $tenant['name'] . ' – ' . $where . ' on ' . $in . ' (allocated by ' . $u['name'] . ')', 'allocation', [], ['employee']);
        return $alloc;
    }

    /**
     * Creates a Reserved stay and its Unpaid bill. Call inside tx().
     * Refuses rooms under maintenance, full rooms and taken beds.
     */
    private function allocate(array $tenant, array $room, string $in, string $out, ?string $bed): array
    {
        if ($room['status'] === 'Maintenance') $this->fail(409, 'That room is under maintenance');
        // Only units free on every night of the stay: never two guests in one unit on the same night.
        $free = $this->freeUnits($room, $in, $out);
        if (!$free) $this->fail(409, 'No unit in ' . $room['name'] . ' is free on all nights from ' . $in . ' to ' . $out);
        if ($bed === null) {
            $bed = $free[0];
        } elseif (!in_array($bed, $free, true)) {
            $this->fail(409, $this->unitCode($room, $bed) . ' is already booked on some of those nights. Choose another unit or other dates.');
        }

        $alloc = [
            'tenant' => $tenant['name'], 'tid' => $tenant['id'], 'room' => $room['id'], 'bed' => $bed,
            'in' => $in, 'out' => $out, 'status' => 'Reserved',
            'cin_at' => '', 'cin_by' => '', 'cout_at' => '', 'cout_by' => '',
        ];
        $id = $this->uid('A');
        $this->put('allocs', $id, $alloc);
        $this->put('bills', $this->uid('B'), [
            'tenant' => $tenant['name'], 'tid' => $tenant['id'], 'alloc' => $id, 'room' => $room['id'], 'bed' => $bed,
            'desc' => $this->stayDesc($room, $in, $out, $bed),
            'amt' => $this->stayAmount($room, $in, $out),
            'status' => 'Unpaid', 'date' => $this->day(0),
            'paid_at' => '', 'method' => '', 'refno' => '', 'recv_by' => '', 'recv_id' => '',
        ]);
        return array_merge($alloc, ['id' => $id]);
    }

    private function allocAction(string $id, string $action, array $b = []): array
    {
        $u = $this->requireRole($action === 'cancel' ? ['admin'] : self::STAFF);
        $a = $this->mustGet('allocs', $id);
        $room = $this->get('rooms', $a['room']);
        $roomLabel = $this->unitLabel((string)$a['room'], (string)$a['bed']);
        $other = $u['role'] === 'admin' ? 'employee' : 'admin';

        if ($action === 'checkin') {
            if ($a['status'] !== 'Reserved') $this->fail(409, 'Only reserved stays can be checked in');
            if ($room && $room['status'] === 'Maintenance') $this->fail(409, 'That room is under maintenance');
            $this->tx(function () use ($a, $room, $u, $id) {
                // The unit must be empty from today to the planned check-out (an overstaying guest, or an earlier
                // guest when this one arrives early, would end up in the same unit).
                $from = min($this->day(0), (string)$a['in']);
                $to = max((string)$a['out'], $this->day(1));
                foreach ($this->list('allocs') as $o) {
                    if ($o['id'] === $id || $o['room'] !== $a['room'] || (string)$o['bed'] !== (string)$a['bed']) continue;
                    if ($o['status'] === 'Checked In' || $this->holdsNights($o, $from, $to)) {
                        $this->fail(409, $this->unitLabel((string)$a['room'], (string)$a['bed']) . ' is still taken by ' . $o['tenant']
                            . ($o['status'] === 'Checked In' ? ' (checked in, due out ' . $o['out'] . '). Check them out first.' : ' (' . $o['in'] . ' → ' . $o['out'] . ').'));
                    }
                }
                $a['status'] = 'Checked In';
                $a['cin_at'] = $this->stamp();
                $a['cin_by'] = $u['name'];
                $this->set('allocs', $a['id'], $a);
                if ($room) {
                    $room['status'] = 'Occupied';
                    $this->set('rooms', $room['id'], $room);
                }
            });
            $this->log($u['name'], 'Checked in ' . $a['tenant'] . ' (' . $roomLabel . ')');
            $this->notify([$other], 'allocation', $u['name'] . ' checked in ' . $a['tenant'] . ' (' . $roomLabel . ')', 'allocation');
            return ['ok' => true];
        }

        if ($action === 'checkout') {
            if ($a['status'] !== 'Checked In') $this->fail(409, 'Only checked-in guests can be checked out');
            $this->tx(function () use ($a, $room, $u) {
                $a['status'] = 'Checked Out';
                $a['cout_at'] = $this->stamp();
                $a['cout_by'] = $u['name'];
                $this->set('allocs', $a['id'], $a);
                // A room taken out of service stays in Maintenance until the request is resolved.
                if ($room && $room['status'] !== 'Maintenance') {
                    $room['status'] = $this->guestsIn($room['id']) > 0 ? 'Occupied' : 'Cleaning';
                    $this->set('rooms', $room['id'], $room);
                }
            });
            $due = $this->tenantDue((string)($a['tid'] ?? ''));
            $this->log($u['name'], 'Checked out ' . $a['tenant'] . ' (' . $roomLabel . ')' . ($due > 0 ? ' with unpaid balance ' . $this->money($due) : ''));
            $msg = $u['name'] . ' checked out ' . $a['tenant'] . ' (' . $roomLabel . ')';
            if ($due > 0) {
                $this->notify(['admin'], 'billing', $a['tenant'] . ' checked out with an unpaid balance of ' . $this->money($due), 'billing', [], ['admin']);
                if ($other === 'employee') $this->notify(['employee'], 'allocation', $msg, 'allocation');
            } else {
                $this->notify([$other], 'allocation', $msg, 'allocation');
            }
            return ['ok' => true, 'due' => $due];
        }

        // arriving late: the guest let the desk know; the reservation stays valid (no automatic no-show) until that time.
        if ($action === 'late') {
            if ($a['status'] !== 'Reserved') $this->fail(409, 'Only reserved stays can be held for a late arrival');
            $until = trim((string)($b['until'] ?? ''));
            if ($until === '') {
                unset($a['late_until'], $a['late_by']);
                $this->set('allocs', $a['id'], $a);
                $this->log($u['name'], 'Removed the late-arrival hold of ' . $a['tenant'] . ' (' . $roomLabel . ')');
                return ['ok' => true];
            }
            $t = preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/', $until) ? strtotime($until) : false;
            if (!$t) $this->fail(400, 'Enter the expected arrival date and time');
            if ($t <= time()) $this->fail(400, 'The expected arrival must be later than now');
            if (substr($until, 0, 10) >= (string)$a['out']) $this->fail(400, 'The expected arrival must be before the check-out date (' . $a['out'] . ')');
            $a['late_until'] = $until;
            $a['late_by'] = $u['name'];
            $this->set('allocs', $a['id'], $a);
            $when = date('M j, g:i A', $t);
            $this->log($u['name'], 'Holding the stay of ' . $a['tenant'] . ' (' . $roomLabel . ') for a late arrival, expected ' . $when);
            $this->notify([$other], 'allocation', $u['name'] . ': ' . $a['tenant'] . ' is arriving late (expected ' . $when . '). ' . $roomLabel . ' stays reserved for them.', 'allocation');
            return ['ok' => true];
        }

        // guest arrived after being marked no-show: valid again and checked in, if the unit is still free.
        if ($action === 'arrived') {
            if ($a['status'] !== 'No-show') $this->fail(409, 'Only no-show stays can be checked in this way');
            if ((string)$a['out'] <= $this->day(0)) $this->fail(409, 'The stay has already ended (check-out ' . $a['out'] . '). Make a new allocation instead.');
            if (!$room) $this->fail(409, 'The room no longer exists');
            if ($room['status'] === 'Maintenance') $this->fail(409, 'That room is under maintenance');
            $this->tx(function () use ($a, $room, $u) {
                $from = $this->day(0);
                $to = max((string)$a['out'], $this->day(1));
                foreach ($this->list('allocs') as $o) {
                    if ($o['id'] === $a['id'] || $o['room'] !== $a['room'] || (string)$o['bed'] !== (string)$a['bed']) continue;
                    if ($o['status'] === 'Checked In' || $this->holdsNights($o, $from, $to)) {
                        $this->fail(409, $this->unitLabel((string)$a['room'], (string)$a['bed']) . ' was given to ' . $o['tenant'] . ' after the no-show. Make a new allocation in another unit.');
                    }
                }
                // The stay bill was removed at the no-show: put it back as it was.
                $has = false;
                foreach ($this->list('bills') as $x) {
                    if (($x['alloc'] ?? '') === $a['id'] && $x['status'] === 'Unpaid') $has = true;
                }
                if (!$has) {
                    $this->put('bills', $this->uid('B'), [
                        'tenant' => $a['tenant'], 'tid' => $a['tid'] ?? '', 'alloc' => $a['id'], 'room' => $room['id'], 'bed' => $a['bed'],
                        'desc' => $this->stayDesc($room, (string)$a['in'], (string)$a['out'], (string)$a['bed']),
                        'amt' => $this->stayAmount($room, (string)$a['in'], (string)$a['out']),
                        'status' => 'Unpaid', 'date' => $this->day(0),
                        'paid_at' => '', 'method' => '', 'refno' => '', 'recv_by' => '', 'recv_id' => '',
                    ]);
                }
                unset($a['noshow_at'], $a['noshow_by'], $a['late_until'], $a['late_by']);
                $a['status'] = 'Checked In';
                $a['cin_at'] = $this->stamp();
                $a['cin_by'] = $u['name'];
                $this->set('allocs', $a['id'], $a);
                $room['status'] = 'Occupied';
                $this->set('rooms', $room['id'], $room);
            });
            $this->log($u['name'], 'Checked in ' . $a['tenant'] . ' (' . $roomLabel . ') who arrived after being marked no-show; stay bill restored');
            $this->notify([$other], 'allocation', $u['name'] . ' checked in ' . $a['tenant'] . ' (' . $roomLabel . '): they arrived late, after being marked no-show', 'allocation');
            return ['ok' => true];
        }

        // no-show: a reserved guest who did not come (either role, from the check-in date on)
        if ($action === 'noshow') {
            if ($a['status'] !== 'Reserved') $this->fail(409, 'Only reserved stays can be marked as no-show');
            if ((string)$a['in'] > $this->day(0)) $this->fail(409, 'The check-in date has not come yet. Cancel the stay instead.');
            $removed = $this->markNoShow($a, $u['name']);
            if ($removed < 0) $this->fail(409, 'This stay was already changed. The page shows the latest now.');
            $this->log($u['name'], 'Marked ' . $a['tenant'] . ' as no-show (' . $roomLabel . ', ' . $a['in'] . ')' . ($removed ? '; removed ' . $removed . ' unpaid bill(s)' : ''));
            $this->notify([$other], 'allocation', $u['name'] . ' marked ' . $a['tenant'] . ' as no-show (' . $roomLabel . ', ' . $a['in'] . '). The unit is free again.', 'allocation');
            return ['ok' => true];
        }

        // cancel
        if ($a['status'] !== 'Reserved') $this->fail(409, 'Only reserved stays can be cancelled');
        $removed = $this->tx(function () use ($a) {
            $a['status'] = 'Cancelled';
            $this->set('allocs', $a['id'], $a);
            return $this->deleteUnpaidBillsOf($a['id']);
        });
        $this->log($u['name'], 'Cancelled the stay of ' . $a['tenant'] . ' (' . $roomLabel . ', ' . $a['in'] . ')' . ($removed ? '; removed ' . $removed . ' unpaid bill(s)' : ''));
        $this->notify(['employee'], 'allocation', $u['name'] . ' cancelled the stay of ' . $a['tenant'] . ' (' . $roomLabel . ', ' . $a['in'] . ')', 'allocation');
        return ['ok' => true];
    }

    /** Marks a reserved stay No-show: the unit is freed and its unpaid stay bill removed. Returns the bills removed, or -1 if it was no longer reserved. */
    private function markNoShow(array $a, string $by): int
    {
        return $this->tx(function () use ($a, $by) {
            $cur = $this->get('allocs', $a['id']);
            if (!$cur || $cur['status'] !== 'Reserved') return -1;
            $cur['status'] = 'No-show';
            $cur['noshow_at'] = $this->stamp();
            $cur['noshow_by'] = $by;
            $this->set('allocs', $cur['id'], $cur);
            return $this->deleteUnpaidBillsOf($cur['id']);
        });
    }

    /**
     * Automatic no-show: a reserved guest who has not checked in Settings > Limits & alerts > "Mark no-show after"
     * days after the check-in date is marked No-show, so the unit is free again. Runs on every request (one quick
     * query; it only writes when there is something to mark) and tells both staff roles.
     */
    /** When a reserved stay becomes a no-show: the check-in time on the check-in date plus the set hours, or the late-arrival hold if later. */
    private function noShowDeadline(array $a, int $hours, string $cin): int
    {
        $base = (strtotime((string)$a['in'] . ' ' . $cin) ?: 0) + 3600 * $hours;
        $hold = (string)($a['late_until'] ?? '');
        return max($base, $hold !== '' ? (strtotime($hold) ?: 0) : 0);
    }

    /**
     * Automatic no-show: a reserved guest who has not checked in "Mark no-show after" hours after the check-in time
     * (Settings > Limits & alerts) is marked No-show, so the unit is free again. A late-arrival hold set by the desk
     * moves this later. Runs on every request (one quick query; it only writes when something is due) and tells both roles.
     */
    private function noShowSweep(): void
    {
        try {
            $settings = $this->kvGet('settings') ?? [];
            $hours = $this->limits($settings)['noShowHours'];
            $cin = preg_match('/^\d{1,2}:\d{2}$/', (string)($settings['cin'] ?? '')) ? (string)$settings['cin'] : '14:00';
            $rows = $this->all("SELECT id FROM docs WHERE col='allocs' AND json_extract(json,'$.status')='Reserved' AND json_extract(json,'$.in') <= ?", [$this->day(0)]);
            $done = [];
            foreach ($rows as $row) {
                $a = $this->get('allocs', $row['id']);
                if (!$a || time() < $this->noShowDeadline($a, $hours, $cin)) continue;
                if ($this->markNoShow($a, 'System') >= 0) {
                    $where = $this->unitLabel((string)$a['room'], (string)$a['bed']);
                    $this->log('System', 'Marked ' . $a['tenant'] . ' as no-show (' . $where . ', ' . $a['in'] . '): not checked in ' . $hours . ' hours after the check-in time'
                        . (($a['late_until'] ?? '') !== '' ? ' or by the expected late arrival (' . $a['late_until'] . ')' : ''), 'system');
                    $done[] = $a['tenant'] . ' (' . $where . ', ' . $a['in'] . ')';
                }
            }
            if ($done) {
                $this->notify(['admin', 'employee'], 'allocation', 'No-show: ' . implode(', ', array_slice($done, 0, 3)) . (count($done) > 3 ? ' and ' . (count($done) - 3) . ' more' : '')
                    . ' did not arrive, so ' . (count($done) === 1 ? 'the reservation was' : 'the reservations were') . ' marked no-show and the unit' . (count($done) === 1 ? ' is' : 's are')
                    . ' free again. If they still come, use "Guest arrived · check in".', 'allocation', [], [], true);
            }
        } catch (Throwable $e) {
            // Never let this housekeeping break the request itself.
            log_message('error', 'No-show sweep: {message}', ['message' => $e->getMessage()]);
        }
    }

    private function deleteAlloc(string $id): array
    {
        $u = $this->requireRole(['admin']);
        $a = $this->mustGet('allocs', $id);
        if ($a['status'] === 'Checked In') $this->fail(409, 'Check the guest out before removing this stay');
        $removed = $this->tx(function () use ($a) {
            $n = $a['status'] === 'Reserved' ? $this->deleteUnpaidBillsOf($a['id']) : 0;
            // Bills that stay (paid ones, or a past stay's) keep the room and bed, so Reports and receipts still show them.
            foreach ($this->list('bills') as $bill) {
                if (($bill['alloc'] ?? '') === $a['id'] && ($bill['room'] ?? '') === '') {
                    $bill['room'] = $a['room'];
                    $bill['bed'] = $a['bed'];
                    $this->set('bills', $bill['id'], $bill);
                }
            }
            $this->del('allocs', $a['id']);
            return $n;
        });
        $this->log($u['name'], 'Removed the ' . strtolower($a['status']) . ' stay of ' . $a['tenant'] . ' (' . $a['in'] . ' → ' . $a['out'] . ')' . ($removed ? '; removed ' . $removed . ' unpaid bill(s)' : ''));
        $this->notify(['employee'], 'allocation', $u['name'] . ' removed the ' . strtolower($a['status']) . ' stay of ' . $a['tenant'] . ' (' . $this->unitLabel((string)$a['room'], (string)$a['bed']) . ', ' . $a['in'] . ' → ' . $a['out'] . ')', 'allocation');
        return ['ok' => true];
    }

    private function deleteUnpaidBillsOf(string $allocId): int
    {
        $n = 0;
        foreach ($this->list('bills') as $bill) {
            if (($bill['alloc'] ?? '') === $allocId && $bill['status'] === 'Unpaid') {
                $this->del('bills', $bill['id']);
                $n++;
            }
        }
        return $n;
    }

    // ----- Bills -----

    private function createBill(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $tenant = $this->get('tenants', (string)($b['tid'] ?? ''));
        if (!$tenant) $this->fail(400, 'Tenant not found');
        $v = $this->clean('bills', $b, ['desc', 'amt']);
        if (($v['desc'] ?? '') === '') $this->fail(400, 'Please enter a description');
        if (!isset($v['amt']) || $v['amt'] <= 0) $this->fail(400, 'Enter an amount greater than zero');
        $bill = $this->addCharge($tenant, $v['desc'], $v['amt']);
        $this->log($u['name'], 'Added a charge of ' . $this->money($bill['amt']) . ' for ' . $tenant['name'] . ': ' . $bill['desc']);
        $this->notify(['employee'], 'billing', $u['name'] . ' added a ' . $this->money($bill['amt']) . ' charge for ' . $tenant['name'] . ': ' . $bill['desc'], 'billing');
        return $bill;
    }

    /** Saves an unpaid extra charge for a tenant; the room and bed come from their current stay, if any. */
    private function addCharge(array $tenant, string $desc, float $amt): array
    {
        $stay = null;
        foreach ($this->list('allocs') as $a) {
            if (($a['tid'] ?? '') === $tenant['id'] && $this->isActive($a)) {
                $stay = $a;
                break;
            }
        }
        $bill = [
            'tenant' => $tenant['name'], 'tid' => $tenant['id'], 'alloc' => '', 'room' => $stay['room'] ?? '', 'bed' => $stay['bed'] ?? '',
            'desc' => $desc, 'amt' => round($amt, 2), 'status' => 'Unpaid', 'date' => $this->day(0),
            'paid_at' => '', 'method' => '', 'refno' => '', 'recv_by' => '', 'recv_id' => '',
        ];
        $id = $this->uid('B');
        $this->put('bills', $id, $bill);
        return array_merge($bill, ['id' => $id]);
    }

    private function updateBill(string $id, array $b): array
    {
        $u = $this->requireRole(['admin']);
        // Read and write in one transaction, so a payment recorded at the same moment is never overwritten.
        [$old, $v] = $this->tx(function () use ($id, $b) {
            $old = $this->mustGet('bills', $id);
            if ($old['status'] !== 'Unpaid') $this->fail(409, 'Paid bills cannot be edited');
            $v = array_merge($old, $this->clean('bills', $b, ['desc', 'amt']));
            unset($v['id']);
            if ($v['desc'] === '') $this->fail(400, 'Please enter a description');
            if ($v['amt'] <= 0) $this->fail(400, 'Enter an amount greater than zero');
            $this->set('bills', $id, $v);
            return [$old, $v];
        });
        $this->log($u['name'], 'Edited the bill of ' . $v['tenant'] . ': ' . $v['desc'] . ' ' . $this->money($v['amt']));
        if ((float)$old['amt'] !== (float)$v['amt'] || $old['desc'] !== $v['desc']) {
            $change = (float)$old['amt'] !== (float)$v['amt'] ? $this->money($old['amt']) . ' → ' . $this->money($v['amt']) : 'now "' . $v['desc'] . '"';
            $this->notify(['employee'], 'billing', $u['name'] . ' changed the bill of ' . $v['tenant'] . ' (' . $old['desc'] . '): ' . $change, 'billing');
        }
        return array_merge($v, ['id' => $id]);
    }

    private function payBill(string $id, array $b): array
    {
        // Admin and employee can record payments; only the admin adds, edits or deletes charges.
        $u = $this->requireRole(['admin', 'employee']);
        $method = (string)($b['method'] ?? '');
        if (!in_array($method, ['Cash', 'GCash'], true)) $this->fail(400, 'Choose a payment method');
        $refno = trim((string)($b['refno'] ?? ''));
        if ($method === 'GCash' && !preg_match('/^[A-Za-z0-9]{6,20}$/', $refno)) {
            $this->fail(400, 'Enter the GCash reference number');
        }
        // Read and write in one transaction (see updateBill).
        $bill = $this->tx(function () use ($id, $b, $u, $method, $refno) {
            $bill = $this->mustGet('bills', $id);
            if ($bill['status'] !== 'Unpaid') $this->fail(409, 'This bill is already paid');
            // The cashier collects the amount shown when the payment dialog opened; refuse if the admin changed it since.
            if (isset($b['amt']) && is_numeric($b['amt']) && abs((float)$b['amt'] - (float)$bill['amt']) > 0.004) {
                $this->fail(409, 'The amount of this bill changed to ' . $this->money($bill['amt']) . '. Check it again before recording the payment');
            }
            $bill['status'] = 'Paid';
            $bill['paid_at'] = $this->day(0);
            $bill['method'] = $method;
            $bill['refno'] = $method === 'GCash' ? $refno : '';
            $bill['recv_by'] = $u['name'];
            $bill['recv_id'] = (string)$u['id'];
            $this->set('bills', $id, $bill);
            return $bill;
        });
        $this->log($u['name'], 'Recorded ' . $method . ' payment of ' . $this->money($bill['amt']) . ' from ' . $bill['tenant'] . ($method === 'GCash' ? ' (ref ' . $refno . ')' : ''));
        if ($u['role'] === 'employee') {
            $this->notify(['admin'], 'billing', $u['name'] . ' recorded a ' . $method . ' payment of ' . $this->money($bill['amt']) . ' from ' . $bill['tenant'] . ' (' . $bill['desc'] . ')', 'billing');
        }
        return $bill;
    }

    /**
     * POST /bills/pay {ids: [...], total, method, refno} — the cashier collects several unpaid bills of one guest
     * in a single payment. All are marked paid together with one receipt number, or none are.
     */
    private function payBills(array $b): array
    {
        $u = $this->requireRole(['admin', 'employee']);
        $ids = is_array($b['ids'] ?? null) ? array_values(array_unique(array_filter($b['ids'], fn($x) => is_string($x) && $x !== ''))) : [];
        if (!$ids || count($ids) > 50) $this->fail(400, 'Choose the bills to pay');
        $method = (string)($b['method'] ?? '');
        if (!in_array($method, ['Cash', 'GCash'], true)) $this->fail(400, 'Choose a payment method');
        $refno = trim((string)($b['refno'] ?? ''));
        if ($method === 'GCash' && !preg_match('/^[A-Za-z0-9]{6,20}$/', $refno)) $this->fail(400, 'Enter the GCash reference number');

        [$bills, $total, $rcpt] = $this->tx(function () use ($ids, $b, $method, $refno, $u) {
            $bills = [];
            $total = 0.0;
            $guest = null;
            foreach ($ids as $id) {
                $bill = $this->get('bills', $id) ?? $this->fail(404, 'One of these bills no longer exists. Refresh and try again');
                if ($bill['status'] !== 'Unpaid') $this->fail(409, 'One of these bills is already paid. Refresh and try again');
                $key = (string)($bill['tid'] ?? '') !== '' ? 't:' . $bill['tid'] : 'n:' . mb_strtolower((string)$bill['tenant']);
                if ($guest !== null && $key !== $guest) $this->fail(400, 'Collect from one guest at a time');
                $guest = $key;
                $total += (float)$bill['amt'];
                $bills[] = $bill;
            }
            // The cashier collects the total shown on screen; refuse if a bill changed since.
            if (isset($b['total']) && is_numeric($b['total']) && abs((float)$b['total'] - $total) > 0.004) {
                $this->fail(409, 'The total changed to ' . $this->money($total) . '. Check the bills again before collecting');
            }
            $rcpt = $this->uid('R');
            foreach ($bills as $bill) {
                $id = $bill['id'];
                $bill = array_merge($bill, [
                    'status' => 'Paid', 'paid_at' => $this->day(0), 'method' => $method, 'refno' => $method === 'GCash' ? $refno : '',
                    'recv_by' => $u['name'], 'recv_id' => (string)$u['id'], 'rcpt' => $rcpt,
                ]);
                $this->set('bills', $id, $bill);
            }
            return [$bills, $total, $rcpt];
        });

        $n = count($bills);
        $who = $bills[0]['tenant'];
        $what = $n === 1 ? $bills[0]['desc'] : $n . ' bills';
        $this->log($u['name'], 'Recorded ' . $method . ' payment of ' . $this->money($total) . ' from ' . $who . ' (' . $what . ', receipt ' . $rcpt . ')' . ($method === 'GCash' ? ' (ref ' . $refno . ')' : ''));
        if ($u['role'] === 'employee') {
            $this->notify(['admin'], 'billing', $u['name'] . ' recorded a ' . $method . ' payment of ' . $this->money($total) . ' from ' . $who . ' (' . $what . ')', 'billing');
        }
        return ['rcpt' => $rcpt, 'total' => round($total, 2), 'ids' => array_column($bills, 'id')];
    }

    // ----- Photos and the guest showcase -----

    /** POST /media (admin): stores one photo sent as a data: URL and returns its id. */
    private function uploadMedia(array $b): array
    {
        $this->requireRole(['admin']);
        $data = is_string($b['data'] ?? null) ? $b['data'] : '';
        if (!preg_match('#^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$#', $data, $m)) $this->fail(400, 'Choose a JPG, PNG or WebP picture');
        if (strlen($m[2]) > 3000000) $this->fail(400, 'That picture is too large');
        $bin = base64_decode($m[2], true);
        $info = $bin === false ? false : @getimagesizefromstring($bin);
        $mime = 'image/' . $m[1];
        if (!$info || ($info['mime'] ?? '') !== $mime) $this->fail(400, 'That file is not a picture');
        $this->pruneMedia();
        if ((int)($this->one('SELECT COUNT(*) n FROM media')['n'] ?? 0) >= 120) $this->fail(409, 'Too many photos. Remove some first');
        $id = $this->uid('M');
        $this->db->query('INSERT INTO media(id,mime,b64,t) VALUES(?,?,?,?)', [$id, $mime, $m[2], time()]);
        return ['id' => $id];
    }

    /** GET /public/media/{id}: the photo itself, cached for a year (ids never change content). */
    private function serveMedia(string $id)
    {
        $row = preg_match('/^M[A-F0-9]{8}$/', $id) ? $this->one('SELECT mime,b64 FROM media WHERE id=?', [$id]) : null;
        if (!$row) return $this->response->setJSON(['error' => 'Not found'])->setStatusCode(404)->noCache();
        $this->response->removeHeader('Cache-Control')->removeHeader('Pragma')->removeHeader('Expires');
        return $this->response->setStatusCode(200)->setContentType($row['mime'], '')
            ->setHeader('Cache-Control', 'public, max-age=31536000, immutable')
            ->setHeader('X-Content-Type-Options', 'nosniff')
            ->setBody((string)base64_decode($row['b64']));
    }

    private function mediaExists(string $id): bool
    {
        return (bool)$this->one('SELECT id FROM media WHERE id=?', [$id]);
    }

    /** Deletes photos no slide or room uses any more (after 10 minutes, so a fresh upload is not lost before it is saved). */
    private function pruneMedia(): void
    {
        $used = array_column($this->showcase()['slides'], 'img');
        foreach ($this->list('rooms') as $r) {
            foreach ($this->roomPhotos($r) as $p) $used[] = $p;
        }
        $used = array_flip($used);
        foreach ($this->all('SELECT id FROM media WHERE t < ?', [time() - 600]) as $row) {
            if (!isset($used[$row['id']])) $this->db->query('DELETE FROM media WHERE id=?', [$row['id']]);
        }
    }

    /** Guest-page showcase: the admin's slides (photo, title, text, shown or hidden) and whether room photos join in. */
    private function showcase(): array
    {
        $sc = $this->kvGet('showcase') ?? [];
        return [
            'rooms' => ($sc['rooms'] ?? true) !== false,
            'slides' => array_values(array_filter($sc['slides'] ?? [], 'is_array')),
            'about' => $this->cleanAbout(is_array($sc['about'] ?? null) ? $sc['about'] : []),
            'faq' => $this->cleanFaq(is_array($sc['faq'] ?? null) ? $sc['faq'] : []),
            'facilities' => array_values(array_intersect(self::FACILITIES, is_array($sc['facilities'] ?? null) ? $sc['facilities'] : [])),
        ];
    }

    /** Questions and answers on the guest home page (up to 12). */
    private function cleanFaq(array $list): array
    {
        $out = [];
        foreach (array_slice($list, 0, 12) as $x) {
            if (!is_array($x)) continue;
            $q = $this->str($this->text($x['q'] ?? ''), 120);
            $a = $this->str($this->text($x['a'] ?? ''), 600);
            if ($q !== '' && $a !== '') $out[] = ['q' => $q, 'a' => $a];
        }
        return $out;
    }

    /** "About us" on the guest home page: title, story, address and up to 4 highlights. */
    private function cleanAbout(array $a): array
    {
        $points = [];
        foreach (array_slice(is_array($a['points'] ?? null) ? $a['points'] : [], 0, 4) as $p) {
            if (!is_array($p)) continue;
            $t = $this->str($this->text($p['t'] ?? ''), 40);
            $d = $this->str($this->text($p['d'] ?? ''), 140);
            if ($t !== '' || $d !== '') $points[] = ['t' => $t, 'd' => $d];
        }
        return [
            'title' => $this->str($this->text($a['title'] ?? ''), 80),
            'text' => $this->str($this->text($a['text'] ?? ''), 1500),
            'address' => $this->str($this->text($a['address'] ?? ''), 200),
            'points' => $points,
        ];
    }

    /** PUT /showcase (admin): saves the whole slide list in its new order. */
    private function saveShowcase(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $in = $b['slides'] ?? [];
        if (!is_array($in) || count($in) > 8) $this->fail(400, 'Up to 8 slides');
        $slides = [];
        foreach (array_values($in) as $x) {
            if (!is_array($x)) $this->fail(400, 'Invalid slide');
            $img = $this->text($x['img'] ?? '');
            if (!preg_match('/^M[A-F0-9]{8}$/', $img) || !$this->mediaExists($img)) $this->fail(400, 'A slide photo was not found. Upload it again');
            $id = $this->text($x['id'] ?? '');
            $slides[] = [
                'id' => preg_match('/^S[A-F0-9]{8}$/', $id) ? $id : $this->uid('S'),
                'img' => $img,
                'title' => $this->str($this->text($x['title'] ?? ''), 80),
                'text' => $this->str($this->text($x['text'] ?? ''), 200),
                'show' => ($x['show'] ?? true) !== false,
            ];
        }
        $cur = $this->showcase();
        $about = is_array($b['about'] ?? null) ? $b['about'] : $cur['about'];
        $faq = is_array($b['faq'] ?? null) ? $this->cleanFaq($b['faq']) : $cur['faq'];
        $fac = is_array($b['facilities'] ?? null) ? array_values(array_intersect(self::FACILITIES, array_map(fn($x) => $this->text($x), $b['facilities']))) : $cur['facilities'];
        $sc = ['rooms' => ($b['rooms'] ?? true) !== false, 'slides' => $slides, 'about' => $this->cleanAbout($about), 'faq' => $faq, 'facilities' => $fac];
        $this->kvSet('showcase', $sc);
        $this->pruneMedia();
        $this->log($u['name'], 'Updated the guest home page (' . count($slides) . ' slide' . (count($slides) === 1 ? '' : 's') . ')');
        return $sc;
    }

    // ----- Maintenance -----

    private function createMaint(array $b): array
    {
        // Employees report issues; the admin receives them (Break and Chill style).
        $u = $this->requireRole(['employee']);
        // No priority any more: a report is sorted by category and age. (Older reports may still carry one; it is not shown.)
        $v = array_merge(['type' => '', 'bed' => ''], $this->clean('maint', $b, ['room', 'bed', 'type', 'issue']));
        if ($v['type'] === '') $this->fail(400, 'Choose a category');
        $room = $this->get('rooms', (string)($v['room'] ?? ''));
        if (!$room) $this->fail(400, 'Room not found');
        if (($v['issue'] ?? '') === '') $this->fail(400, 'Please describe the issue');
        $this->checkMaintBed($room, $v['bed']);
        // Employees only report; closing the room is the admin's decision (Room Management or the report's details).
        $block = false;

        $doc = [
            'room' => $room['id'], 'bed' => $v['bed'], 'type' => $v['type'], 'issue' => $v['issue'], 'status' => 'Open',
            'date' => $this->day(0), 'at' => $this->stamp(), 'by' => $u['name'], 'by_id' => $u['id'], 'resolved_at' => '', 'resolved_by' => '',
        ];
        $id = $this->newId('maint', $b, 'M');
        $this->tx(function () use ($id, $doc, $room, $block) {
            $this->put('maint', $id, $doc);
            if ($block && $room['status'] !== 'Maintenance') {
                $room['status'] = 'Maintenance';
                $this->set('rooms', $room['id'], $room);
            }
        });

        $tail = $block ? ' (room taken out of service)' : '';
        $where = $this->unitLabel($room['id'], (string)$doc['bed']);
        $kind = $doc['type'] !== '' ? $doc['type'] . ' ' : '';
        $this->log($u['name'], 'Reported ' . ($kind !== '' ? $doc['type'] . ' issue' : 'maintenance') . ' in ' . $where . ': ' . $doc['issue'] . $tail);
        $to = [$u['role'] === 'admin' ? 'employee' : 'admin'];
        // page "maint#<id>": tapping the bell notice opens this report's details.
        $this->notify($to, 'maint', $u['name'] . ' reported ' . (preg_match('/^[AEIOU]/i', $kind) ? 'an ' : 'a ') . $kind . 'issue in ' . $where . ': ' . $doc['issue'] . $tail, 'maint#' . $id, [], ['admin', 'employee']);
        return array_merge($doc, ['id' => $id]);
    }

    private function updateMaint(string $id, array $b): array
    {
        // Only the admin starts, fixes, reopens or edits a report; employees follow it.
        $u = $this->requireRole(['admin']);
        $old = $this->mustGet('maint', $id);
        // from: the status the admin saw; refuse if it changed meanwhile (e.g. a window left open).
        if (isset($b['from']) && is_string($b['from']) && $b['from'] !== $old['status']) {
            $this->fail(409, 'This report is already ' . ($old['status'] === 'Resolved' ? 'fixed' : $old['status']) . '. The page shows the latest now.');
        }
        $editable = ['room', 'bed', 'type', 'issue', 'status'];
        $clean = $this->clean('maint', $b, ['room', 'bed', 'type', 'issue', 'status']);
        $v = array_merge($old, array_intersect_key($clean, array_flip($editable)));
        unset($v['id']);
        if ($v['issue'] === '') $this->fail(400, 'Please describe the issue');
        $v += ['bed' => '', 'type' => ''];
        // Check the room and bed only when they change, so a report on a removed room or bed can still be moved along.
        $roomChanged = $v['room'] !== $old['room'];
        if ($roomChanged && !array_key_exists('bed', $clean)) $v['bed'] = ''; // a bed does not carry over to another room
        if ($roomChanged || (string)$v['bed'] !== (string)($old['bed'] ?? '')) {
            $newRoom = $this->get('rooms', (string)$v['room']);
            if (!$newRoom) $this->fail(400, 'Room not found');
            $this->checkMaintBed($newRoom, (string)$v['bed']);
        }

        $statusChanged = $v['status'] !== $old['status'];
        $resolvedNow = $statusChanged && $v['status'] === 'Resolved';
        if ($resolvedNow) {
            $v['resolved_at'] = $this->stamp();
            $v['resolved_by'] = $u['name'];
        } elseif ($statusChanged && $old['status'] === 'Resolved') {
            $v['resolved_at'] = '';
            $v['resolved_by'] = '';
        }

        $restored = $this->tx(function () use ($id, $v, $resolvedNow) {
            $this->set('maint', $id, $v);
            return $resolvedNow ? $this->releaseRoom($v['room']) : null;
        });

        $roomName = $this->roomLabel($v['room']);
        $before = $old;
        unset($before['id']);
        if ($v != $before) {
            $what = $statusChanged ? 'status ' . $old['status'] . ' → ' . $v['status'] : 'details';
            $this->log($u['name'], 'Updated maintenance "' . $v['issue'] . '" in ' . $roomName . ': ' . $what . ($restored ? '; room back to ' . $restored : ''));
        }
        if ($statusChanged) {
            $other = 'employee';
            $reporter = (string)($v['by_id'] ?? '');
            $msg = $u['name'] . ' marked "' . $v['issue'] . '" in ' . $roomName . ' as ' . $v['status'] . ($restored ? ' – the room is ' . $restored . ' again' : '');
            $this->notify([$other], 'maint', $msg, 'maint#' . $id, $resolvedNow && $reporter !== '' ? [$reporter] : []);
            if ($resolvedNow && $reporter !== '') {
                $this->notify(['u:' . $reporter], 'maint', 'Your maintenance request "' . $v['issue'] . '" in ' . $roomName . ' was resolved by ' . $u['name'], 'maint#' . $id);
            }
        }
        return array_merge($v, ['id' => $id]);
    }

    /** A report's bed must be one of the room's beds (A, B, ...) or '' for the whole room. */
    private function checkMaintBed(array $room, string $bed): void
    {
        if ($bed === '') return;
        $n = max(0, min(26, (int)($room['beds'] ?? 0)));
        if (strlen($bed) !== 1 || ord($bed) < 65 || ord($bed) >= 65 + $n) $this->fail(400, 'That unit is not in ' . $room['name']);
    }

    private function deleteMaint(string $id): array
    {
        $u = $this->requireRole(['admin']);
        $old = $this->mustGet('maint', $id);
        $restored = $this->tx(function () use ($id, $old) {
            $this->del('maint', $id);
            return $old['status'] !== 'Resolved' ? $this->releaseRoom($old['room']) : null;
        });
        $this->log($u['name'], 'Deleted maintenance request "' . $old['issue'] . '" in ' . $this->roomLabel($old['room']) . ($restored ? '; room back to ' . $restored : ''));
        $this->notify(['employee'], 'maint', $u['name'] . ' deleted the maintenance request "' . $old['issue'] . '" in ' . $this->roomLabel($old['room']) . ($restored ? ' (room back to ' . $restored . ')' : ''), 'maint');
        return ['ok' => true];
    }

    /**
     * When a room in Maintenance has no unresolved request left, put it back
     * in service (Occupied if guests are in, else Available). Returns the new status or null.
     */
    private function releaseRoom(string $roomId): ?string
    {
        $room = $this->get('rooms', $roomId);
        if (!$room || $room['status'] !== 'Maintenance') return null;
        foreach ($this->list('maint') as $m) {
            if ($m['room'] === $roomId && $m['status'] !== 'Resolved') return null;
        }
        $room['status'] = $this->guestsIn($roomId) > 0 ? 'Occupied' : 'Available';
        $this->set('rooms', $roomId, $room);
        return $room['status'];
    }

    // ----- Announcements -----

    private function createAnn(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $v = array_merge(['aud' => 'All'], $this->clean('ann', $b, ['title', 'body', 'aud']));
        if (($v['title'] ?? '') === '' || ($v['body'] ?? '') === '') $this->fail(400, 'Please enter a title and a message');
        $doc = ['title' => $v['title'], 'body' => $v['body'], 'date' => $this->day(0), 'aud' => $v['aud'], 'by' => $u['name']];
        $id = $this->newId('ann', $b, 'N');
        $this->put('ann', $id, $doc);
        $this->log($u['name'], 'Posted announcement "' . $doc['title'] . '" for ' . $doc['aud']);
        // Employees hear about every post; guest posts (All/Tenants) also show on the guest page.
        $this->notify(['employee'], 'ann', $u['name'] . ' posted an announcement: ' . $doc['title'], 'ann');
        return array_merge($doc, ['id' => $id]);
    }

    private function updateAnn(string $id, array $b): array
    {
        $u = $this->requireRole(['admin']);
        $old = $this->mustGet('ann', $id);
        $v = array_merge($old, $this->clean('ann', $b, ['title', 'body', 'aud', 'pin']));
        unset($v['id']);
        if ($v['title'] === '' || $v['body'] === '') $this->fail(400, 'Please enter a title and a message');
        $pinChanged = (string)($old['pin'] ?? '') !== (string)($v['pin'] ?? '');
        $textChanged = $old['title'] !== $v['title'] || $old['body'] !== $v['body'] || ($old['aud'] ?? '') !== ($v['aud'] ?? '');
        $this->tx(function () use ($id, $v, $pinChanged) {
            // Only one pinned notice: pinning this one unpins the others.
            if ($pinChanged && ($v['pin'] ?? '') === 'yes') {
                foreach ($this->list('ann') as $x) {
                    if ($x['id'] !== $id && ($x['pin'] ?? '') === 'yes') $this->set('ann', $x['id'], array_merge($x, ['pin' => '']));
                }
            }
            $this->set('ann', $id, $v);
        });
        if ($pinChanged) $this->log($u['name'], (($v['pin'] ?? '') === 'yes' ? 'Pinned' : 'Unpinned') . ' announcement "' . $v['title'] . '"');
        if ($textChanged) {
            $this->log($u['name'], 'Edited announcement "' . $v['title'] . '"');
            $this->notify(['employee'], 'ann', $u['name'] . ' edited the announcement "' . $v['title'] . '"', 'ann');
        }
        return array_merge($v, ['id' => $id]);
    }

    private function deleteSimple(string $c, string $id): array
    {
        $u = $this->requireRole(['admin']);
        $old = $this->mustGet($c, $id);
        $this->del($c, $id);
        $what = [
            'bills' => fn($x) => 'bill of ' . $x['tenant'] . ' (' . $x['desc'] . ', ' . $this->money($x['amt']) . ')',
            'ann'   => fn($x) => 'announcement "' . $x['title'] . '"',
            'res'   => fn($x) => 'reservation ' . $x['ref'] . ' (' . $x['name'] . ')',
            'inq'   => fn($x) => 'inquiry from ' . $x['name'],
        ][$c] ?? fn($x) => $c . ' ' . $id;
        $this->log($u['name'], 'Deleted ' . $what($old));
        if ($c === 'bills') {
            $this->notify(['employee'], 'billing', $u['name'] . ' deleted the ' . strtolower($old['status']) . ' bill of ' . $old['tenant'] . ' (' . $old['desc'] . ', ' . $this->money($old['amt']) . ')', 'billing');
        } elseif ($c === 'ann') {
            $this->notify(['employee'], 'ann', $u['name'] . ' removed the announcement "' . $old['title'] . '"', 'ann');
        }
        return ['ok' => true];
    }

    // ----- Reservations (decided by the admin; guests create them on the guest page) -----

    private function decideReservation(string $id, array $b): array
    {
        $u = $this->requireRole(['admin']);
        $r = $this->mustGet('res', $id);
        $status = $b['status'] ?? '';
        if (!in_array($status, ['Approved', 'Declined'], true)) $this->fail(400, 'Invalid status');
        if ($r['status'] !== 'Pending') $this->fail(409, 'This reservation was already decided');

        $reason = $status === 'Declined' ? mb_substr(trim((string)(is_scalar($b['reason'] ?? null) ? $b['reason'] : '')), 0, 200) : '';
        $sameGuest = ($b['sameGuest'] ?? false) === true; // the admin confirmed a second unit for this guest
        $alloc = $this->tx(function () use ($r, $status, $u, $reason, $sameGuest) {
            $alloc = $status === 'Approved' ? $this->approve($r, $sameGuest) : null;
            $r['status'] = $status;
            $r['decided_by'] = $u['name'];
            $r['reason'] = $reason;
            $this->set('res', $r['id'], $r);
            return $alloc;
        });

        $owner = (string)($r['owner'] ?? '');
        $roomName = $this->roomLabel($r['room']);
        if ($alloc) {
            $where = $this->unitLabel((string)$r['room'], (string)$alloc['bed']);
            $this->log($u['name'], 'Approved reservation ' . $id . ' (' . $r['name'] . ', ' . $where . ', ' . $r['date'] . ')');
            if ($owner !== '') {
                $this->notify(['u:' . $owner], 'reservation', $u['name'] . ' approved your reservation ' . $id . ' for ' . $where . ' on ' . $r['date'], 'status');
            }
            $walkin = ($r['src'] ?? '') === 'walkin';
            $this->notify(['employee'], 'allocation', 'New arrival: ' . $r['name'] . ' – ' . $where . ' on ' . $r['date'] . ' (' . ($walkin ? 'walk-in request' : 'reservation') . ' ' . $id . ' approved by ' . $u['name'] . ')', 'allocation', [], ['employee']);
        } else {
            $this->log($u['name'], 'Declined reservation ' . $id . ' (' . $r['name'] . ')' . ($reason !== '' ? ': ' . $reason : ''));
            if (($r['src'] ?? '') === 'walkin' && ($r['by_id'] ?? '') !== '') {
                $this->notify(['u:' . $r['by_id']], 'allocation', $u['name'] . ' declined the walk-in request for ' . $r['name'] . ' (' . $roomName . ')' . ($reason !== '' ? ': ' . $reason : ''), 'allocation');
            }
            if ($owner !== '') {
                $this->notify(['u:' . $owner], 'reservation', $u['name'] . ' declined your reservation ' . $id . ' for ' . $roomName, 'status');
            }
        }
        return ['ok' => true];
    }

    /** Creates the tenant (if new), the stay and its bill for an approved reservation. Call inside tx(). */
    private function approve(array $r, bool $sameGuest = false): array
    {
        $room = $this->get('rooms', $r['room']);
        if (!$room) $this->fail(400, 'That room no longer exists');
        if ($room['status'] === 'Maintenance') $this->fail(409, 'That room is under maintenance');

        // Reuse a tenant only when the name AND the phone or email match, so a guest who merely shares a
        // name never gets someone else's bills (or adds theirs to that person's balance).
        $tenant = null;
        // Phones compare by their last 10 digits, so 0917 123 4567 and +63 917 123 4567 are the same guest.
        $contact = $this->contactKey((string)$r['contact']);
        foreach ($this->list('tenants') as $t) {
            if (strcasecmp(trim($t['name']), trim($r['name'])) !== 0 || $contact === '') continue;
            $sameEmail = $this->contactKey((string)($t['email'] ?? '')) === $contact;
            $samePhone = $this->contactKey((string)($t['phone'] ?? '')) === $contact;
            if ($sameEmail || $samePhone) {
                $tenant = $t;
                break;
            }
        }
        if (!$tenant) {
            $tenant = [
                'name' => $r['name'], 'phone' => str_contains($r['contact'], '@') ? '' : $r['contact'],
                'country' => '–', 'email' => str_contains($r['contact'], '@') ? $r['contact'] : '',
            ];
            $tid = $this->uid('T');
            $this->put('tenants', $tid, $tenant);
            $tenant['id'] = $tid;
        }
        $out = $this->validDate((string)($r['out'] ?? '')) && $r['out'] > $r['date'] ? $r['out'] : date('Y-m-d', strtotime($r['date'] . ' +1 day'));
        $beds = max(1, (int)($r['beds'] ?? 1));
        // Units free on every night of the requested stay (not just tonight).
        $free = count($this->freeUnits($room, $r['date'], $out));
        if ($beds > $free) $this->fail(409, ($free ? 'Only ' . $free . ' unit' . ($free === 1 ? ' is' : 's are') : 'No unit is') . ' free in ' . $room['name'] . ' for ' . $r['date'] . ' → ' . $out . ' (the guest asked for ' . $beds . ')');
        // An existing guest who already has a stay on those nights would be booked twice.
        if (!empty($tenant['id']) && !$sameGuest && ($clash = $this->guestClash($tenant['id'], $r['date'], $out))) {
            $this->fail(409, $tenant['name'] . ' already has ' . $this->stayWhere($clash) . '. Decline this request, or approve anyway to give them another unit.');
        }
        if ($beds > 1) {
            $first = null;
            $letters = [];
            for ($k = 0; $k < $beds; $k++) {
                $a = $this->allocate($tenant, $room, $r['date'], $out, null);
                $first = $first ?? $a;
                $letters[] = $a['bed'];
            }
            return array_merge($first, ['bed' => implode(', ', $letters)]);
        }
        return $this->allocate($tenant, $room, $r['date'], $out, null);
    }

    // ----- Inquiries: either staff role marks one as answered, so nobody replies twice -----

    /** PUT /inq/{id} {answered: bool, note?} | {claim: bool} | {spam: bool} */
    private function answerInquiry(string $id, array $b): array
    {
        $u = $this->requireRole(self::STAFF);
        $q = $this->mustGet('inq', $id);
        unset($q['id']);
        if (array_key_exists('claim', $b)) return $this->claimInquiry($id, $q, $u, $b['claim'] === true);
        if (array_key_exists('spam', $b)) return $this->spamInquiry($id, $q, $u, $b['spam'] === true);
        $other = $u['role'] === 'admin' ? 'employee' : 'admin';
        if (($b['answered'] ?? false) === true) {
            if (($q['ans_by'] ?? '') !== '') $this->fail(409, $q['ans_by'] . ' already answered this inquiry');
            if (($q['spam'] ?? '') !== '') $this->fail(409, 'This inquiry is marked as spam');
            $note = mb_substr(trim((string)(is_scalar($b['note'] ?? null) ? $b['note'] : '')), 0, 500);
            $q = array_merge($q, ['ans_by' => $u['name'], 'ans_id' => $u['id'], 'ans_at' => gmdate('c'), 'ans_note' => $note,
                'claim_by' => '', 'claim_id' => '', 'claim_at' => '']);
            $this->set('inq', $id, $q);
            $this->log($u['name'], 'Answered the inquiry from ' . $q['name'] . ($note !== '' ? ': ' . $note : ''));
            $this->notify([$other], 'inquiry', $u['name'] . ' answered the inquiry from ' . $q['name'] . ($note !== '' ? ': ' . mb_substr($note, 0, 120) : ''), 'inq');
        } else {
            if (($q['ans_by'] ?? '') === '') return array_merge($q, ['id' => $id]);
            // Undo: the one who answered, or the admin.
            if ($u['role'] !== 'admin' && ($q['ans_id'] ?? '') !== $u['id']) $this->fail(403, 'Only ' . $q['ans_by'] . ' or the admin can undo this');
            $q = array_merge($q, ['ans_by' => '', 'ans_id' => '', 'ans_at' => '', 'ans_note' => '']);
            $this->set('inq', $id, $q);
            $this->log($u['name'], 'Marked the inquiry from ' . $q['name'] . ' as not answered');
            $this->notify([$other], 'inquiry', $u['name'] . ' marked the inquiry from ' . $q['name'] . ' as not answered yet', 'inq');
        }
        return array_merge($q, ['id' => $id]);
    }

    /** "I'm replying": shows every other staff member who is handling the guest, so two people don't call the same guest. */
    private function claimInquiry(string $id, array $q, array $u, bool $on): array
    {
        if (($q['ans_by'] ?? '') !== '') $this->fail(409, $q['ans_by'] . ' already answered this inquiry');
        $cur = (string)($q['claim_id'] ?? '');
        if ($on) {
            if (($q['spam'] ?? '') !== '') $this->fail(409, 'This inquiry is marked as spam');
            if ($cur === $u['id']) return array_merge($q, ['id' => $id]);
            if ($cur !== '') $this->fail(409, $q['claim_by'] . ' is already replying to this guest');
            $q = array_merge($q, ['claim_by' => $u['name'], 'claim_id' => $u['id'], 'claim_at' => gmdate('c')]);
            $this->set('inq', $id, $q);
            $this->log($u['name'], 'Is replying to the inquiry from ' . $q['name']);
            $this->notify(['admin', 'employee'], 'inquiry', $u['name'] . ' is replying to the inquiry from ' . $q['name'], 'inq');
        } else {
            if ($cur === '') return array_merge($q, ['id' => $id]);
            if ($cur !== $u['id'] && $u['role'] !== 'admin') $this->fail(403, 'Only ' . $q['claim_by'] . ' or the admin can let go of this');
            $who = $q['claim_by'];
            $q = array_merge($q, ['claim_by' => '', 'claim_id' => '', 'claim_at' => '']);
            $this->set('inq', $id, $q);
            $this->log($u['name'], 'Stopped replying to the inquiry from ' . $q['name'] . ($cur !== $u['id'] ? ' (was ' . $who . ')' : ''));
            $this->notify(['admin', 'employee'], 'inquiry', ($cur !== $u['id'] ? $u['name'] . ' took the inquiry from ' . $q['name'] . ' off ' . $who : $u['name'] . ' is no longer replying to the inquiry from ' . $q['name']) . '. Anyone can reply now.', 'inq');
        }
        return array_merge($q, ['id' => $id]);
    }

    /** Spam: junk or rude messages leave the Waiting list (and the counts). Either staff role can mark or unmark. */
    private function spamInquiry(string $id, array $q, array $u, bool $on): array
    {
        if ($on) {
            if (($q['ans_by'] ?? '') !== '') $this->fail(409, $q['ans_by'] . ' already answered this inquiry');
            if (($q['spam'] ?? '') !== '') return array_merge($q, ['id' => $id]);
            $q = array_merge($q, ['spam' => 'yes', 'spam_by' => $u['name'], 'claim_by' => '', 'claim_id' => '', 'claim_at' => '']);
            $this->log($u['name'], 'Marked the inquiry from ' . $q['name'] . ' as spam');
        } else {
            if (($q['spam'] ?? '') === '') return array_merge($q, ['id' => $id]);
            $q = array_merge($q, ['spam' => '', 'spam_by' => '']);
            $this->log($u['name'], 'Moved the inquiry from ' . $q['name'] . ' out of spam');
        }
        $this->set('inq', $id, $q);
        return array_merge($q, ['id' => $id]);
    }

    /** DELETE /inq/spam (admin): removes every inquiry marked as spam. */
    private function deleteSpam(): array
    {
        $u = $this->requireRole(['admin']);
        $n = 0;
        foreach ($this->list('inq') as $q) {
            if (($q['spam'] ?? '') === '') continue;
            $this->del('inq', $q['id']);
            $n++;
        }
        if ($n) $this->log($u['name'], 'Deleted ' . $n . ' spam inquir' . ($n === 1 ? 'y' : 'ies'));
        return ['ok' => true, 'deleted' => $n];
    }

    // ----- Charge requests: the employee asks, the admin approves (a bill is created) -----

    /** POST /creq {tid, desc, amt} (employee) */
    private function createChargeReq(array $b): array
    {
        $u = $this->requireRole(['employee']);
        $tenant = $this->get('tenants', (string)($b['tid'] ?? ''));
        if (!$tenant) $this->fail(400, 'Choose the tenant');
        $v = $this->clean('creq', $b, ['desc', 'amt']);
        if (($v['desc'] ?? '') === '') $this->fail(400, 'Please enter what the charge is for');
        if (!isset($v['amt']) || $v['amt'] <= 0) $this->fail(400, 'Enter an amount greater than zero');
        $doc = [
            'tenant' => $tenant['name'], 'tid' => $tenant['id'], 'desc' => $v['desc'], 'amt' => round((float)$v['amt'], 2),
            'status' => 'Pending', 'by' => $u['name'], 'by_id' => $u['id'], 'date' => $this->day(0),
            'decided_by' => '', 'reason' => '', 'bill' => '',
        ];
        $id = $this->uid('C');
        $this->put('creq', $id, $doc);
        $this->log($u['name'], 'Asked to add a charge of ' . $this->money($doc['amt']) . ' for ' . $tenant['name'] . ': ' . $doc['desc']);
        $this->notify(['admin'], 'billing', $u['name'] . ' asks to add a ' . $this->money($doc['amt']) . ' charge for ' . $tenant['name'] . ': ' . $doc['desc'], 'billing', [], ['admin']);
        return array_merge($doc, ['id' => $id]);
    }

    /** PUT /creq/{id} {status: Approved|Declined, amt?, desc?, reason?} (admin) */
    private function decideChargeReq(string $id, array $b): array
    {
        $u = $this->requireRole(['admin']);
        $q = $this->mustGet('creq', $id);
        unset($q['id']);
        if ($q['status'] !== 'Pending') $this->fail(409, 'This request was already decided');
        $status = $b['status'] ?? '';
        if (!in_array($status, ['Approved', 'Declined'], true)) $this->fail(400, 'Invalid status');
        if ($status === 'Approved') {
            // The admin may correct the amount or the description before approving.
            $v = array_merge(['desc' => $q['desc'], 'amt' => $q['amt']], $this->clean('creq', $b, ['desc', 'amt']));
            if ($v['desc'] === '') $this->fail(400, 'Please enter a description');
            if ($v['amt'] <= 0) $this->fail(400, 'Enter an amount greater than zero');
            $tenant = $this->get('tenants', (string)$q['tid']);
            if (!$tenant) $this->fail(409, 'That tenant record no longer exists');
            $bill = $this->tx(function () use ($tenant, $v, $q, $id, $u) {
                $bill = $this->addCharge($tenant, $v['desc'], (float)$v['amt']);
                $this->set('creq', $id, array_merge($q, ['status' => 'Approved', 'decided_by' => $u['name'], 'desc' => $v['desc'], 'amt' => $bill['amt'], 'bill' => $bill['id']]));
                return $bill;
            });
            $changed = (float)$bill['amt'] !== (float)$q['amt'] ? ' (changed from ' . $this->money($q['amt']) . ')' : '';
            $this->log($u['name'], 'Approved the charge request of ' . $q['by'] . ': ' . $this->money($bill['amt']) . ' for ' . $q['tenant'] . ' (' . $bill['desc'] . ')');
            $this->notify(['u:' . $q['by_id']], 'billing', $u['name'] . ' approved your charge request: ' . $this->money($bill['amt']) . $changed . ' for ' . $q['tenant'] . ' (' . $bill['desc'] . '). It is ready to collect.', 'billing', [], ['employee']);
            return ['ok' => true, 'bill' => $bill['id']];
        }
        $reason = mb_substr(trim((string)(is_scalar($b['reason'] ?? null) ? $b['reason'] : '')), 0, 200);
        $this->set('creq', $id, array_merge($q, ['status' => 'Declined', 'decided_by' => $u['name'], 'reason' => $reason]));
        $this->log($u['name'], 'Declined the charge request of ' . $q['by'] . ' for ' . $q['tenant'] . ' (' . $q['desc'] . ')' . ($reason !== '' ? ': ' . $reason : ''));
        $this->notify(['u:' . $q['by_id']], 'billing', $u['name'] . ' declined your charge request for ' . $q['tenant'] . ' (' . $q['desc'] . ')' . ($reason !== '' ? ': ' . $reason : ''), 'billing');
        return ['ok' => true];
    }

    /** DELETE /creq/{id}: the employee withdraws their own pending request; the admin can remove any. */
    private function deleteChargeReq(string $id): array
    {
        $u = $this->requireRole(self::STAFF);
        $q = $this->mustGet('creq', $id);
        if ($u['role'] !== 'admin' && (($q['by_id'] ?? '') !== $u['id'] || $q['status'] !== 'Pending')) {
            $this->fail(403, 'You can only withdraw your own pending requests');
        }
        $this->del('creq', $id);
        $this->log($u['name'], ($u['role'] === 'admin' ? 'Removed' : 'Withdrew') . ' the charge request for ' . $q['tenant'] . ' (' . $q['desc'] . ')');
        if ($u['role'] !== 'admin' && $q['status'] === 'Pending') {
            $this->notify(['admin'], 'billing', $u['name'] . ' withdrew the charge request for ' . $q['tenant'] . ' (' . $q['desc'] . ')', 'billing');
        }
        return ['ok' => true];
    }

    // ------------------------------------------------------------------
    // Public guest website (no account): rooms, reservation, status, inquiry
    // ------------------------------------------------------------------

    private function publicApi(string $m, array $p, array $b): array
    {
        $key = $m . ' ' . implode('/', array_slice($p, 1, 2));
        if (count($p) === 1 && $m === 'GET') return $this->publicInfo();
        if (count($p) === 2 && $key === 'POST res') return $this->publicReserve($b);
        if (count($p) === 3 && $m === 'GET' && $p[1] === 'res') return $this->publicStatus($p[2]);
        if (count($p) === 2 && $key === 'POST inq') return $this->publicInquiry($b);
        $this->fail(404, 'Not found');
    }

    /** GET /public — only what a guest may see: no names, stays or anything private. */
    private function publicInfo(): array
    {
        $s = $this->kvGet('settings') ?? [];
        $settings = [];
        foreach (['name', 'cur', 'cin', 'cout', 'email', 'phone', 'fb', 'msgr', 'ig'] as $k) {
            $settings[$k] = (string)($s[$k] ?? '');
        }
        $settings['online'] = ($s['online'] ?? true) !== false;
        $settings['fees'] = is_array($s['fees'] ?? null) ? $s['fees'] : [];
        // The website's booking limits, so the reservation form can follow them.
        $L = $this->limits($s);
        $settings['limits'] = ['ahead' => $L['ahead'], 'maxNights' => $L['maxNights'], 'units' => $L['units'], 'waiting' => $L['waiting']];

        $rooms = array_map(fn($r) => [
            'id' => $r['id'], 'name' => (string)$r['name'], 'beds' => (int)$r['beds'],
            'rate' => $this->num($r['rate'] ?? 0), 'mrate' => $this->num($r['mrate'] ?? 0),
            'desc' => (string)($r['desc'] ?? ''), 'status' => (string)$r['status'],
            'free' => max(0, $r['free']), 'bookable' => $this->isBookable($r), 'photo' => (string)($r['photo'] ?? ''),
            'photos' => $this->roomPhotos($r), 'amen' => array_values(array_filter(is_array($r['amen'] ?? null) ? $r['amen'] : [], 'is_string')),
            'rules' => (string)($r['rules'] ?? ''), 'bedtype' => (string)($r['bedtype'] ?? ''), 'size' => $this->num($r['size'] ?? 0),
        ], $this->roomsWithBeds($this->list('allocs')));
        $sc = $this->showcase();
        $showcase = [
            'rooms' => $sc['rooms'],
            'about' => $sc['about'], 'faq' => $sc['faq'], 'facilities' => $sc['facilities'],
            'slides' => array_values(array_map(fn($x) => ['id' => $x['id'], 'img' => $x['img'], 'title' => $x['title'], 'text' => $x['text']],
                array_filter($sc['slides'], fn($x) => $x['show']))),
        ];

        $ann = array_filter($this->announcements(), fn($a) => in_array($a['aud'] ?? 'All', ['All', 'Tenants'], true));
        $ann = array_map(fn($a) => [
            'id' => $a['id'], 'title' => (string)$a['title'], 'body' => (string)$a['body'], 'date' => (string)$a['date'],
        ], array_slice(array_values($ann), 0, 10));

        return ['settings' => $settings, 'rooms' => $rooms, 'ann' => $ann, 'showcase' => $showcase, 'today' => $this->day(0)];
    }

    /** POST /public/res {name, contact, room, date} — creates a Pending reservation with a reference number. */
    private function publicReserve(array $b): array
    {
        $this->limit('res', 10, 3600);
        if (!$this->onlineReservations()) {
            $this->fail(409, 'Online reservations are closed right now. Please call or message us.');
        }
        $x = $this->newReservation($b, []);
        $what = $x['what'];
        $ref = $x['ref'];
        $this->log($x['name'], 'Online reservation ' . $ref . ' for ' . $what, 'guest');
        $this->notify(['admin', 'employee'], 'reservation',
            'New online reservation ' . $ref . ': ' . $x['name'] . ' for ' . $what . ($x['note'] !== '' ? ' · note: ' . mb_substr($x['note'], 0, 80) : ''), 'allocation', [], ['admin']);
        return ['ref' => $ref, 'status' => 'Pending', 'room' => $x['room']['name'], 'date' => $x['date'], 'out' => $x['out'], 'beds' => $x['beds']];
    }

    /**
     * POST /res — a booking made at the front desk. Employee: a walk-in request the admin approves.
     * With {inq: id} (either role) it books the guest of an inquiry; the admin's booking is approved at once.
     */
    private function createWalkin(array $b): array
    {
        $inqId = mb_substr($this->field($b, 'inq'), 0, 40);
        $u = $this->requireRole($inqId !== '' ? self::STAFF : ['employee']);
        $q = null;
        if ($inqId !== '') {
            $q = $this->get('inq', $inqId) ?? $this->fail(404, 'That inquiry no longer exists');
            if (($q['res'] ?? '') !== '') $this->fail(409, 'This inquiry was already booked as ' . $q['res']);
            if (($q['spam'] ?? '') !== '') $this->fail(409, 'This inquiry is marked as spam');
        }
        $x = $this->newReservation($b, ['src' => 'walkin', 'by' => $u['name'], 'by_id' => $u['id']]);
        if ($q) {
            // Link the booking; a guest who got booked has been answered.
            $link = ['res' => $x['ref'], 'claim_by' => '', 'claim_id' => '', 'claim_at' => ''];
            if (($q['ans_by'] ?? '') === '') {
                $link += ['ans_by' => $u['name'], 'ans_id' => $u['id'], 'ans_at' => gmdate('c'), 'ans_note' => 'Booked as ' . $x['ref'] . ': ' . $x['what']];
            }
            $this->set('inq', $inqId, array_merge($q, $link));
            $this->log($u['name'], 'Booked the inquiry from ' . $q['name'] . ' as ' . $x['ref']);
        }
        if ($u['role'] === 'admin') {
            $this->decideReservation($x['ref'], ['status' => 'Approved']);
            return ['ref' => $x['ref'], 'status' => 'Approved'];
        }
        $this->log($u['name'], 'Sent walk-in request ' . $x['ref'] . ' for ' . $x['name'] . ': ' . $x['what']);
        $this->notify(['admin'], 'reservation',
            ($q ? 'Booking request from ' . $u['name'] . ' (guest inquiry)' : 'Walk-in request from ' . $u['name']) . ': ' . $x['name'] . ' for ' . $x['what'] . ($x['note'] !== '' ? ' · note: ' . mb_substr($x['note'], 0, 80) : ''), 'allocation', [], ['admin']);
        return ['ref' => $x['ref'], 'status' => 'Pending'];
    }

    /** Validates and saves a Pending reservation (guest or walk-in). Returns its details. */
    private function newReservation(array $b, array $extra): array
    {
        $name = $this->guestName($b);
        $contact = $this->guestContact($b);
        $room = $this->get('rooms', mb_substr($this->field($b, 'room'), 0, 40));
        if (!$room) $this->fail(400, 'Please choose a room');

        // Limits from Settings > Limits & alerts: the website ones apply to guests ($extra is empty), the longest stay to everyone.
        $guest = !$extra;
        $L = $this->limits();
        $date = $this->field($b, 'date');
        $ahead = $guest ? $L['ahead'] : 365;
        if (!$this->validDate($date) || $date < $this->day(0)) $this->fail(400, 'Choose a move-in date from today on');
        if ($date > $this->day($ahead)) {
            $this->fail(400, $guest
                ? 'Online reservations open up to ' . $ahead . ' day' . ($ahead === 1 ? '' : 's') . ' ahead. Choose a move-in date on or before ' . date('M j, Y', strtotime($this->day($ahead))) . '.'
                : 'Choose a move-in date up to one year ahead');
        }
        // Check-out: after move-in, at most a year later (older pages send none: one night).
        $out = $this->field($b, 'out');
        if ($out === '') $out = date('Y-m-d', strtotime($date . ' +1 day'));
        if (!$this->validDate($out) || $out <= $date) $this->fail(400, 'Choose a check-out date after the move-in date');
        $this->checkStayLength($date, $out);
        $beds = $this->field($b, 'beds');
        $beds = $beds === '' ? 1 : (ctype_digit($beds) ? (int)$beds : 0);
        if ($beds < 1 || $beds > 26) $this->fail(400, 'Choose how many units you need');
        if ($guest && $beds > $L['units']) {
            $this->fail(400, 'You can request up to ' . $L['units'] . ' unit' . ($L['units'] === 1 ? '' : 's') . ' at a time. For more, message us.');
        }
        $note = mb_substr($this->field($b, 'note'), 0, 500);

        $ref = $this->tx(function () use ($name, $contact, $room, $date, $out, $beds, $note, $extra, $guest, $L) {
            if (($room['status'] ?? '') === 'Maintenance') $this->fail(409, 'That room is under maintenance. Please choose another room.');
            // Enough units free on every night of the stay?
            $free = count($this->freeUnits($room, $date, $out));
            if ($free < 1) $this->fail(409, $room['name'] . ' is fully booked for ' . $date . ' → ' . $out . '. Please choose other dates or another room.');
            if ($beds > $free) $this->fail(409, 'Only ' . $free . ' unit' . ($free === 1 ? ' is' : 's are') . ' free in ' . $room['name'] . ' for those dates');
            // The same person twice on the same nights: a request still waiting, or a stay already booked.
            $key = $this->contactKey($contact);
            foreach ($this->list('res') as $r) {
                if ($r['status'] === 'Pending' && $key !== '' && $this->contactKey((string)$r['contact']) === $key
                    && $r['date'] < $out && $date < ($r['out'] ?: date('Y-m-d', strtotime($r['date'] . ' +1 day')))) {
                    $this->fail(409, $extra
                        ? 'This guest already has request ' . $r['ref'] . ' waiting for the admin on overlapping dates.'
                        : 'You already have reservation ' . $r['ref'] . ' for overlapping dates. Check its status with that reference number.');
                }
            }
            // A guest may have only so many requests waiting at once (told apart by phone or email).
            if ($guest && $key !== '') {
                $waiting = array_values(array_filter($this->list('res'),
                    fn($r) => $r['status'] === 'Pending' && $this->contactKey((string)$r['contact']) === $key));
                if (count($waiting) >= $L['waiting']) {
                    $refs = implode(', ', array_map(fn($r) => $r['ref'], array_slice($waiting, 0, 3)));
                    $this->fail(409, 'You already have ' . count($waiting) . ' request' . (count($waiting) === 1 ? '' : 's') . ' waiting for review ('
                        . $refs . '). Please wait until ' . (count($waiting) === 1 ? 'it is' : 'they are') . ' decided before sending another.');
                }
            }
            if ($key !== '') {
                foreach ($this->list('tenants') as $t) {
                    $same = $this->contactKey((string)($t['email'] ?? '')) === $key || $this->contactKey((string)($t['phone'] ?? '')) === $key;
                    if (!$same || strcasecmp(trim($t['name']), trim($name)) !== 0) continue;
                    if ($clash = $this->guestClash($t['id'], $date, $out)) {
                        $this->fail(409, $extra
                            ? $t['name'] . ' already has ' . $this->stayWhere($clash) . '.'
                            : 'You already have a booking on those dates. Message us if you need to change it.');
                    }
                }
            }
            do {
                $ref = 'TI-' . random_int(100000, 999999);
            } while ($this->get('res', $ref));
            $this->put('res', $ref, array_merge([
                'ref' => $ref, 'owner' => '', 'name' => $name, 'contact' => $contact,
                'room' => $room['id'], 'date' => $date, 'out' => $out, 'beds' => $beds, 'note' => $note,
                'status' => 'Pending', 'decided_by' => '', 'reason' => '', 'src' => '', 'by' => '', 'by_id' => '',
                'at' => gmdate('c'),
            ], $extra));
            return $ref;
        });

        $n = $this->nights($date, $out);
        $what = $room['name'] . ', ' . $date . ' → ' . $out . ' (' . $n . ' night' . ($n === 1 ? '' : 's') . ($beds > 1 ? ', ' . $beds . ' beds' : '') . ')';
        return ['ref' => $ref, 'name' => $name, 'room' => $room, 'date' => $date, 'out' => $out, 'beds' => $beds, 'note' => $note, 'what' => $what];
    }

    /** GET /public/res/{ref} — status of one reservation; never returns the contact details. */
    private function publicStatus(string $raw): array
    {
        // A guesser mostly gets misses, so only misses count towards the strict limit.
        // Found lookups (a guest's own list refreshing every 20 s) have a looser cap.
        if ($this->overLimit('status', 30, 600)) $this->fail(429, self::TOO_MANY);
        $ref = strtoupper(preg_replace('/\s+/', '', $raw));
        if (!preg_match('/^TI-\d{6}$/', $ref)) {
            $this->hit('status');
            $this->fail(400, 'Enter the reference number, for example TI-123456');
        }
        $r = $this->get('res', $ref);
        if (!$r) {
            $this->hit('status');
            $this->fail(404, 'No reservation found with that reference number.');
        }
        $this->limit('status-ok', 300, 600);

        $s = $this->kvGet('settings') ?? [];
        $when = date('M j, Y', strtotime($r['date']) ?: time());
        // "14:00" → "2:00 PM", the same way the guest page shows the check-in time.
        $cin = (string)($s['cin'] ?? '');
        $cinTime = preg_match('/^\d{1,2}:\d{2}$/', $cin) ? date('g:i A', strtotime('2000-01-01 ' . $cin)) : $cin;
        $message = match ($r['status']) {
            'Approved' => 'Approved — your bed is reserved. Bring your reference number on ' . $when
                . ($cinTime !== '' ? '; check-in starts at ' . $cinTime : '') . '.',
            'Declined' => 'Sorry, we could not accept this request. Contact us for other dates or rooms.',
            default    => 'Waiting for the front desk to review your request.',
        };
        return [
            'ref' => $ref, 'status' => $r['status'], 'room' => $this->roomLabel((string)$r['room']),
            'date' => $r['date'], 'out' => (string)($r['out'] ?? ''), 'beds' => max(1, (int)($r['beds'] ?? 1)),
            'name' => $this->shortName((string)$r['name']), 'message' => $message,
        ];
    }

    /** POST /public/inq {name, contact, topic?, msg} — a question for the front desk. */
    private function publicInquiry(array $b): array
    {
        $this->limit('inq', 5, 3600);
        $name = $this->guestName($b);
        $contact = $this->guestContact($b);
        $msg = $this->field($b, 'msg');
        $len = mb_strlen($msg);
        if ($len < 5 || $len > 1000) $this->fail(400, 'Write a message of 5 to 1000 characters');
        // Optional topic picked on the contact page; anything unknown is stored as no topic.
        $topic = $this->field($b, 'topic');
        if (!in_array($topic, $this->enum['inq.topic'], true)) $topic = '';

        $doc = ['name' => $name, 'contact' => $contact, 'topic' => $topic, 'msg' => $msg, 'date' => $this->day(0), 'at' => gmdate('c')];
        $this->put('inq', $this->uid('Q'), $doc);
        $this->log($name, 'Sent an inquiry from the guest page', 'guest');
        $short = $len > 80 ? mb_substr($msg, 0, 80) . '…' : $msg;
        $this->notify(['admin', 'employee'], 'inquiry', 'New inquiry from ' . $name . ($topic ? ' (' . $topic . ')' : '') . ': ' . $short, 'inq', [], ['admin', 'employee']);
        return ['ok' => true];
    }

    /** A trimmed text field from a guest's request body; '' when missing or not text (e.g. an array). */
    private function field(array $b, string $k): string
    {
        $x = $b[$k] ?? '';
        return is_scalar($x) ? trim((string)$x) : '';
    }

    private function guestName(array $b): string
    {
        $name = preg_replace('/\s+/u', ' ', $this->field($b, 'name'));
        $len = mb_strlen($name);
        if ($len < 2 || $len > 80) $this->fail(400, 'Enter your full name (2 to 80 characters)');
        return $name;
    }

    /** A phone number or an email address. */
    private function guestContact(array $b): string
    {
        $c = $this->field($b, 'contact');
        if (!$this->emailOk($c) && !preg_match('/^[+0-9][0-9\s()-]{6,19}$/', $c)) {
            $this->fail(400, 'Enter a valid phone number or email');
        }
        return $c;
    }

    /** "Isabella Silva" → "Isabella S." */
    private function shortName(string $name): string
    {
        $w = preg_split('/\s+/u', trim($name), -1, PREG_SPLIT_NO_EMPTY);
        if (!$w) return '';
        if (count($w) === 1) return $w[0];
        return $w[0] . ' ' . mb_strtoupper(mb_substr(end($w), 0, 1)) . '.';
    }

    private function onlineReservations(): bool
    {
        return (($this->kvGet('settings') ?? [])['online'] ?? true) !== false;
    }

    /** The thresholds from Settings > Limits & alerts; anything missing or out of range is the default. */
    private function limits(?array $settings = null): array
    {
        $settings ??= $this->kvGet('settings') ?? [];
        $raw = is_array($settings['limits'] ?? null) ? $settings['limits'] : [];
        $out = [];
        foreach (self::LIMITS as $k => [$def, $lo, $hi]) {
            $v = $raw[$k] ?? null;
            $out[$k] = is_int($v) && $v >= $lo && $v <= $hi ? $v : $def;
        }
        return $out;
    }

    /** Validates the Limits & alerts form: every value a whole number inside its range. */
    private function cleanLimits(mixed $b): array
    {
        if (!is_array($b)) $this->fail(400, 'Invalid limits');
        $out = [];
        foreach (self::LIMITS as $k => [$def, $lo, $hi, $label]) {
            $v = $b[$k] ?? $def;
            if (is_string($v) && preg_match('/^\d+$/', trim($v))) $v = (int)trim($v);
            if (is_float($v) && floor($v) === $v) $v = (int)$v;
            if (!is_int($v)) $this->fail(400, $label . ': enter a whole number');
            if ($v < $lo || $v > $hi) $this->fail(400, $label . ': enter a number from ' . $lo . ' to ' . $hi);
            $out[$k] = $v;
        }
        return $out;
    }

    /** Refuses a stay longer than the Longest stay limit. */
    private function checkStayLength(string $in, string $out): void
    {
        $max = $this->limits()['maxNights'];
        if ($this->nights($in, $out) > $max) {
            $this->fail(400, 'A stay can be at most ' . $max . ' night' . ($max === 1 ? '' : 's') . '. Choose an earlier check-out date.');
        }
    }

    /**
     * What is past its alert threshold right now: {res, bills, maint, inq} => ids. Each item that has just become
     * overdue is told once in the bell (the keys already told are kept in kv 'late_told').
     */
    private function overdueSweep(array $L, array $bills, array $res, array $maint, array $inq): array
    {
        $now = time();
        $ts = fn(string $x) => $x === '' ? null : (strtotime($x) ?: null);
        $late = [
            // A request without a sent time (made before this was added) is never flagged.
            'res' => array_values(array_filter($res, fn($r) => $r['status'] === 'Pending'
                && ($t = $ts((string)($r['at'] ?? ''))) !== null && $t <= $now - 3600 * $L['resHours'])),
            'bills' => array_values(array_filter($bills, fn($x) => $x['status'] === 'Unpaid'
                && (string)($x['date'] ?? '') !== '' && $x['date'] <= $this->day(-$L['billDays']))),
            'maint' => array_values(array_filter($maint, fn($m) => $m['status'] !== 'Resolved'
                && (string)($m['date'] ?? '') !== '' && $m['date'] <= $this->day(-$L['maintDays']))),
            // Older inquiries have only a date: counted from the start of that day.
            'inq' => array_values(array_filter($inq, fn($q) => ($q['ans_by'] ?? '') === '' && ($q['spam'] ?? '') === '' && ($q['res'] ?? '') === ''
                && ($t = $ts((string)(($q['at'] ?? '') ?: ($q['date'] ?? '')))) !== null && $t <= $now - 3600 * $L['inqHours'])),
        ];
        $ids = array_map(fn($list) => array_map(fn($x) => $x['id'], $list), $late);

        $keys = [];
        foreach ($ids as $c => $list) {
            foreach ($list as $id) $keys[] = $c . ':' . $id;
        }
        $told = $this->kvGet('late_told');
        $told = is_array($told) ? $told : [];
        sort($keys);
        sort($told);
        if ($keys === $told) return $ids;

        $this->tx(function () use ($keys, $late, $L) {
            // Read again inside the write lock, so two screens refreshing at once tell it only once.
            $told = $this->kvGet('late_told');
            $told = is_array($told) ? $told : [];
            $new = fn(string $c) => array_values(array_filter($late[$c], fn($x) => !in_array($c . ':' . $x['id'], $told, true)));
            $count = fn(int $n, string $one, string $many) => $n . ' ' . ($n === 1 ? $one : $many);
            $names = fn(array $xs, callable $f) => implode(', ', array_map($f, array_slice($xs, 0, 3))) . (count($xs) > 3 ? ' and ' . (count($xs) - 3) . ' more' : '');

            if ($xs = $new('res')) {
                $this->notify(['admin'], 'reservation', $count(count($xs), 'reservation request has', 'reservation requests have') . ' waited over '
                    . $L['resHours'] . ' h for a decision: ' . $names($xs, fn($r) => $r['ref'] . ' ' . $r['name']), 'allocation', [], ['admin'], true);
            }
            if ($xs = $new('bills')) {
                $this->notify(['admin', 'employee'], 'billing', $count(count($xs), 'bill is', 'bills are') . ' unpaid for over '
                    . $count($L['billDays'], 'day', 'days') . ': ' . $names($xs, fn($x) => ($x['tenant'] ?? '') . ' (' . number_format((float)$x['amt'], 2) . ')'),
                    'billing', [], ['admin', 'employee'], true);
            }
            if ($xs = $new('maint')) {
                $this->notify(['admin'], 'maint', $count(count($xs), 'repair is', 'repairs are') . ' still not fixed after '
                    . $count($L['maintDays'], 'day', 'days') . ': ' . $names($xs, fn($m) => $this->unitLabel((string)$m['room'], (string)($m['bed'] ?? '')) . ' - ' . mb_substr((string)$m['issue'], 0, 40)),
                    count($xs) === 1 ? 'maint#' . $xs[0]['id'] : 'maint', [], ['admin'], true);
            }
            if ($xs = $new('inq')) {
                $this->notify(['admin', 'employee'], 'inquiry', $count(count($xs), 'guest inquiry has', 'guest inquiries have') . ' no answer after '
                    . $L['inqHours'] . ' h: ' . $names($xs, fn($q) => $q['name']), 'inq', [], ['employee'], true);
            }
            // Keep only what is still overdue, so an item that is settled and later overdue again is told again.
            $this->kvSet('late_told', $keys);
        });
        return $ids;
    }

    // ------------------------------------------------------------------
    // Settings, users, notifications
    // ------------------------------------------------------------------

    private function settings(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $old = $this->kvGet('settings') ?? [];
        $s = [];
        foreach (['name', 'cur', 'cin', 'cout', 'email', 'phone'] as $k) {
            $s[$k] = $this->str($b[$k] ?? '', 100);
        }
        if (!$s['name']) $this->fail(400, 'Hotel name is required');
        $wasOnline = ($old['online'] ?? true) !== false;
        $online = $wasOnline;
        if (array_key_exists('online', $b)) {
            if (!is_bool($b['online']) && !in_array($b['online'], [0, 1], true)) $this->fail(400, 'Invalid online reservations setting');
            $online = (bool)$b['online'];
        }
        $s['online'] = $online;
        foreach (['fb', 'msgr', 'ig'] as $k) {
            $url = array_key_exists($k, $b) ? trim($this->text($b[$k])) : (string)($old[$k] ?? '');
            if ($url !== '' && (!preg_match('#^https://[^\s<>"]+$#i', $url) || strlen($url) > 200)) {
                $this->fail(400, 'Social links must start with https://');
            }
            $s[$k] = $url;
        }
        $s['fees'] = array_key_exists('fees', $b) ? $this->cleanFees($b['fees']) : $this->cleanFees($old['fees'] ?? []);
        $oldLimits = $this->limits($old);
        $s['limits'] = array_key_exists('limits', $b) ? $this->cleanLimits($b['limits']) : $oldLimits;
        $this->kvSet('settings', $s);
        if ($s['limits'] !== $oldLimits) {
            $changed = [];
            foreach (self::LIMITS as $k => [, , , $label]) {
                if ($s['limits'][$k] !== $oldLimits[$k]) $changed[] = $label . ' ' . $oldLimits[$k] . ' -> ' . $s['limits'][$k];
            }
            $this->log($u['name'], 'Changed limits & alerts: ' . implode(', ', $changed));
            $this->notify(['employee'], 'settings', $u['name'] . ' changed the limits & alerts (' . implode(', ', $changed) . ')', 'dashboard');
        }
        // Saved from the Limits & alerts tab: the hotel profile did not change, so no hotel-settings notice.
        if (!empty($b['limitsOnly'])) return $s;

        $profileChanged = false;
        foreach (['name', 'cur', 'cin', 'cout', 'email', 'phone'] as $k) {
            if ($s[$k] !== (string)($old[$k] ?? '')) $profileChanged = true;
        }
        if ($online !== $wasOnline) {
            $state = $online ? 'on' : 'off';
            $this->log($u['name'], 'Turned online reservations ' . $state);
            $this->notify(['employee'], 'settings', 'Online reservations turned ' . $state . ' by ' . $u['name'], 'dashboard');
        }
        if ($profileChanged || $online === $wasOnline) {
            $this->log($u['name'], 'Updated the hotel settings');
            $this->notify(['employee'], 'settings', $u['name'] . ' updated the hotel settings', 'dashboard');
        }
        return $s;
    }

    /** Standard fees (late check-out, extra bed…): name, amount and per what. Up to 10. */
    private function cleanFees(mixed $list): array
    {
        if (!is_array($list)) $this->fail(400, 'Invalid fees');
        $out = [];
        foreach (array_slice($list, 0, 10) as $x) {
            if (!is_array($x)) continue;
            $n = $this->str($this->text($x['n'] ?? ''), 40);
            $a = $x['a'] ?? '';
            $unit = $this->text($x['u'] ?? 'once');
            if ($n === '') continue;
            if (!is_numeric($a) || (float)$a < 0 || (float)$a > 1e6) $this->fail(400, 'Enter a valid amount for ' . $n);
            if (!in_array($unit, ['once', 'hour', 'night', 'person'], true)) $unit = 'once';
            $out[] = ['n' => $n, 'a' => round(0 + $a, 2), 'u' => $unit];
        }
        return $out;
    }

    private function users(string $m, array $p, array $b): array
    {
        $u = $this->requireRole(['admin']);
        $id = $p[1] ?? null;

        if (!$id && $m === 'POST') {
            $name = $this->str($b['name'] ?? '', 80);
            $email = strtolower(trim((string)($b['email'] ?? '')));
            $username = strtolower(trim((string)($b['username'] ?? '')));
            $pw = (string)($b['password'] ?? '');
            if (!$name || !$this->emailOk($email)) $this->fail(400, 'Enter a name and a valid email');
            if (!$this->usernameOk($username)) $this->fail(400, self::BAD_USERNAME);
            if (!in_array($b['role'] ?? '', ['admin', 'employee'], true)) $this->fail(400, 'Invalid role');
            if (!$this->pwOk($pw)) $this->fail(400, 'Password needs 8+ characters with a letter and a number');
            if ($this->one('SELECT id FROM users WHERE email=?', [$email])) $this->fail(409, 'That email is already in use');
            if ($this->one('SELECT id FROM users WHERE username=?', [$username])) $this->fail(409, self::USERNAME_TAKEN);
            $this->addUser($name, $email, $username, $b['role'], $pw, $this->str($b['phone'] ?? '', 40));
            $this->log($u['name'], 'Created ' . $b['role'] . ' account @' . $username . ' (' . $email . ')');
            return ['ok' => true];
        }

        $t = $id ? $this->one('SELECT * FROM users WHERE id=?', [$id]) : null;
        if (!$t) $this->fail(404, 'Not found');

        if ($m === 'POST' && ($p[2] ?? '') === 'reset' && count($p) === 3) {
            $pw = (string)($b['password'] ?? '');
            if (!$this->pwOk($pw)) $this->fail(400, 'Password needs 8+ characters with a letter and a number');
            $this->db->query('UPDATE users SET hash=?,fails=0,lock_until=0 WHERE id=?', [password_hash($pw, PASSWORD_DEFAULT), $id]);
            $this->log($u['name'], 'Reset password for @' . $t['username'] . ' (' . $t['email'] . ')');
            $this->notify(['u:' . $id], 'account', $u['name'] . ' reset your password. Use the new password the next time you sign in.', 'account');
            return ['ok' => true];
        }

        // Unlock after 5 wrong passwords, without changing the password.
        if ($m === 'POST' && ($p[2] ?? '') === 'unlock' && count($p) === 3) {
            $this->db->query('UPDATE users SET fails=0,lock_until=0 WHERE id=?', [$id]);
            $this->log($u['name'], 'Unlocked account @' . $t['username']);
            $this->notify(['u:' . $id], 'account', $u['name'] . ' unlocked your account. You can sign in again with your usual password.', 'account');
            return ['ok' => true];
        }

        if ($m === 'PUT' && count($p) === 2) {
            $name = $this->str($b['name'] ?? $t['name'], 80);
            $email = strtolower(trim((string)($b['email'] ?? $t['email'])));
            $username = strtolower(trim((string)($b['username'] ?? $t['username'])));
            $role = $b['role'] ?? $t['role'];
            $phone = array_key_exists('phone', $b) ? $this->str($b['phone'], 40) : (string)$t['phone'];
            $active = array_key_exists('active', $b) ? (int)(bool)$b['active'] : (int)$t['active'];
            if (!$name || !$this->emailOk($email)) $this->fail(400, 'Enter a name and a valid email');
            if (!$this->usernameOk($username)) $this->fail(400, self::BAD_USERNAME);
            if (!in_array($role, self::ALL_ROLES, true) || (($t['role'] === 'tenant') !== ($role === 'tenant'))) $this->fail(400, 'Invalid role');
            if ($email !== $t['email'] && $this->one('SELECT id FROM users WHERE email=?', [$email])) $this->fail(409, 'That email is already in use');
            if ($username !== $t['username'] && $this->one('SELECT id FROM users WHERE username=?', [$username])) $this->fail(409, self::USERNAME_TAKEN);
            if ($role !== $t['role'] || ((int)$t['active'] && !$active)) $this->guard($t, $u);
            $this->db->query('UPDATE users SET name=?,email=?,username=?,role=?,active=?,phone=? WHERE id=?', [$name, $email, $username, $role, $active, $phone, $id]);
            $what = [];
            if ($username !== $t['username']) $what[] = 'username @' . $t['username'] . ' → @' . $username;
            if ($role !== $t['role']) $what[] = 'role ' . $t['role'] . ' → ' . $role;
            if ($active !== (int)$t['active']) $what[] = $active ? 'enabled' : 'disabled';
            $this->log($u['name'], 'Updated account @' . $username . ($what ? ' (' . implode(', ', $what) . ')' : ''));
            return ['ok' => true];
        }

        if ($m === 'DELETE' && count($p) === 2) {
            $this->guard($t, $u);
            $this->db->query('DELETE FROM users WHERE id=?', [$id]);
            $this->db->query('DELETE FROM notes WHERE uid=?', [$id]);
            $this->log($u['name'], 'Deleted account @' . $t['username'] . ' (' . $t['email'] . ')');
            return ['ok' => true];
        }
        $this->fail(404, 'Not found');
    }

    /** Deletes the user's own notifications: the given ids, or all of them. */
    private function clearNotes(array $b): array
    {
        $u = $this->requireUser();
        $ids = $b['ids'] ?? null;
        if ($ids === null) {
            $this->db->query('DELETE FROM notes WHERE uid=?', [$u['id']]);
        } else {
            if (!is_array($ids) || count($ids) > 500) $this->fail(400, 'Invalid ids');
            $ids = array_values(array_unique(array_map('intval', array_filter($ids, 'is_numeric'))));
            if ($ids) {
                $marks = implode(',', array_fill(0, count($ids), '?'));
                $this->db->query('DELETE FROM notes WHERE uid=? AND id IN (' . $marks . ')', array_merge([$u['id']], $ids));
            }
        }
        return ['ok' => true, 'unread' => $this->unreadCount($u['id'])];
    }

    private function readNotes(array $b): array
    {
        $u = $this->requireUser();
        $ids = $b['ids'] ?? null;
        if ($ids === null) {
            $this->db->query('UPDATE notes SET read=1 WHERE uid=? AND read=0', [$u['id']]);
        } else {
            if (!is_array($ids) || count($ids) > 500) $this->fail(400, 'Invalid ids');
            $ids = array_values(array_unique(array_map('intval', array_filter($ids, 'is_numeric'))));
            if ($ids) {
                $marks = implode(',', array_fill(0, count($ids), '?'));
                $this->db->query('UPDATE notes SET read=1 WHERE uid=? AND id IN (' . $marks . ')', array_merge([$u['id']], $ids));
            }
        }
        return ['ok' => true, 'unread' => $this->unreadCount($u['id'])];
    }

    /**
     * Sends a bell notification. $to entries: 'admin' | 'employee' | 'tenant'
     * (every active user with that role) or 'u:<userId>'. The acting user
     * and anyone in $exclude never receive it.
     */
    private function notify(array $to, string $type, string $msg, string $page, array $exclude = [], array $actionFor = [], bool $includeSelf = false): void
    {
        // $actionFor: roles for which this notice is a to-do (shown under "Needs action" in the bell).
        $uids = [];
        $roleOf = [];
        foreach (array_unique($to) as $target) {
            if (str_starts_with($target, 'u:')) {
                $row = $this->one('SELECT id,role FROM users WHERE id=? AND active=1', [substr($target, 2)]);
                if ($row) {
                    $uids[] = $row['id'];
                    $roleOf[$row['id']] = $row['role'];
                }
            } elseif (in_array($target, self::ALL_ROLES, true)) {
                foreach ($this->all('SELECT id,role FROM users WHERE role=? AND active=1', [$target]) as $row) {
                    $uids[] = $row['id'];
                    $roleOf[$row['id']] = $row['role'];
                }
            }
        }
        // The one who did it is not told about their own action (an automatic notice, $includeSelf, is for everyone).
        if ($this->user && !$includeSelf) $exclude[] = $this->user['id'];
        $uids = array_diff(array_unique($uids), $exclude);
        if (!$uids) return;

        $this->db->query('DELETE FROM notes WHERE t < ?', [gmdate('c', time() - 60 * 86400)]);
        $now = gmdate('c');
        $msg = mb_substr($msg, 0, 300);
        foreach ($uids as $uid) {
            $act = in_array($roleOf[$uid] ?? '', $actionFor, true) ? 1 : 0;
            $this->db->query('INSERT INTO notes(uid,t,type,msg,page,read,act) VALUES(?,?,?,?,?,0,?)', [$uid, $now, $type, $msg, $page, $act]);
        }
    }

    private function unreadCount(string $uid): int
    {
        return (int)($this->one('SELECT COUNT(*) n FROM notes WHERE uid=? AND read=0', [$uid])['n'] ?? 0);
    }

    // ------------------------------------------------------------------
    // Backup, restore, reset
    // ------------------------------------------------------------------

    private function backup(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $this->verifyOwnPassword($u, $b);
        $c = [];
        foreach ($this->cols as $k) {
            $c[$k] = $this->list($k);
        }
        $this->log($u['name'], 'Downloaded a backup');
        return ['version' => self::SCHEMA, 'created' => gmdate('c'), 'settings' => $this->kvGet('settings'), 'collections' => $c];
    }

    private function restore(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $this->verifyOwnPassword($u, $b);
        $backup = $b['backup'] ?? null;
        if (!is_array($backup) || !is_array($backup['collections'] ?? null)) $this->fail(400, 'That is not a valid backup');
        $version = (int)($backup['version'] ?? 1);
        if ($version < 1 || $version > self::SCHEMA) $this->fail(400, 'This backup version is not supported');

        $data = [];
        $total = 0;
        foreach ($this->cols as $k) {
            $rows = $backup['collections'][$k] ?? ($k === 'creq' ? [] : null);
            if (!is_array($rows)) $this->fail(400, 'Backup is missing ' . $k);
            $seen = [];
            $data[$k] = [];
            foreach ($rows as $r) {
                if (!is_array($r) || ++$total > 20000) $this->fail(400, 'That is not a valid backup');
                $id = (string)($r['id'] ?? '');
                if (!preg_match('/^[A-Za-z0-9-]{1,40}$/', $id) || isset($seen[$id])) $this->fail(400, 'Backup has an invalid id in ' . $k);
                $seen[$id] = true;
                $v = ['id' => $id];
                foreach ($this->fields[$k] as $f) {
                    if (!array_key_exists($f, $r) || $r[$f] === null) continue;
                    $x = $r[$f];
                    if (in_array($f, $this->numeric, true)) {
                        if (!is_numeric($x)) $this->fail(400, 'Backup has an invalid ' . $k . '.' . $f);
                        $v[$f] = 0 + $x;
                    } else {
                        if (!is_scalar($x)) $this->fail(400, 'Backup has an invalid ' . $k . '.' . $f);
                        $v[$f] = mb_substr(trim((string)$x), 0, in_array($f, $this->longText, true) ? 2000 : 200);
                    }
                }
                if ($k === 'rooms') {
                    foreach (['photos', 'amen'] as $f) {
                        if (is_array($r[$f] ?? null)) {
                            $v[$f] = array_values(array_filter(array_map(fn($x) => is_string($x) ? mb_substr($x, 0, 40) : '', array_slice($r[$f], 0, 12)), fn($x) => $x !== ''));
                        }
                    }
                }
                $data[$k][] = $v;
            }
        }
        $data = $this->upgradeCollections($data);
        foreach ($this->enum as $key => $allowed) {
            [$k, $f] = explode('.', $key);
            foreach ($data[$k] as $doc) {
                if (!in_array($doc[$f], $allowed, true)) $this->fail(400, 'Backup has an invalid ' . $k . ' ' . $f . ': ' . $doc[$f]);
            }
        }

        $settings = null;
        if (is_array($backup['settings'] ?? null)) {
            $settings = $this->kvGet('settings') ?? [];
            foreach (['name', 'cur', 'cin', 'cout', 'email', 'phone', 'fb', 'msgr', 'ig'] as $s) {
                if (isset($backup['settings'][$s]) && is_scalar($backup['settings'][$s])) {
                    $settings[$s] = $this->str($backup['settings'][$s], 100);
                }
            }
            if (($settings['name'] ?? '') === '') $settings['name'] = 'Tuluyan Inn';
            // Backups made before the guest website have no 'online' flag: keep the current one.
            $flag = $backup['settings']['online'] ?? null;
            if (is_bool($flag) || in_array($flag, [0, 1], true)) $settings['online'] = (bool)$flag;
            $settings['online'] = ($settings['online'] ?? true) !== false;
        }

        $this->tx(function () use ($data, $settings) {
            foreach ($this->cols as $k) {
                $this->db->query('DELETE FROM docs WHERE col=?', [$k]);
                foreach ($data[$k] as $doc) {
                    $this->put($k, $doc['id'], $doc);
                }
            }
            if ($settings !== null) $this->kvSet('settings', $settings);
        });
        $this->log($u['name'], 'Restored data from a backup (version ' . $version . ', ' . $total . ' records)');
        $this->notify(['employee'], 'system', $u['name'] . ' restored the system data from a backup', 'dashboard');
        return ['ok' => true];
    }

    private function reset(array $b): array
    {
        $u = $this->requireRole(['admin']);
        $this->verifyOwnPassword($u, $b);
        $this->seedDemo();
        $this->log($u['name'], 'Reset the system to demo data');
        $this->notify(['employee'], 'system', $u['name'] . ' reset the system to the demo data', 'dashboard');
        return ['ok' => true];
    }

    private function verifyOwnPassword(array $u, array $b): void
    {
        $this->checkAuthLimit();
        if (!password_verify((string)($b['password'] ?? ''), $u['hash'])) {
            $this->log($u['name'], 'Wrong password for a backup action');
            $this->fail(400, 'Password is incorrect');
        }
    }

    // ------------------------------------------------------------------
    // Domain helpers
    // ------------------------------------------------------------------

    private function isActive(array $a): bool
    {
        return in_array($a['status'] ?? '', ['Reserved', 'Checked In'], true);
    }

    /** Every room with its computed `free` beds and `guests` (checked in). */
    private function roomsWithBeds(array $allocs): array
    {
        return array_map(function ($r) use ($allocs) {
            $r['free'] = count($this->freeBeds($r, $allocs)); // units free tonight
            $r['guests'] = count(array_filter($allocs, fn($a) => $a['room'] === $r['id'] && $a['status'] === 'Checked In'));
            return $r;
        }, $this->list('rooms'));
    }

    /** A guest can reserve a room that has a free bed and is not under maintenance. Needs `free`. */
    private function isBookable(array $room): bool
    {
        return (int)($room['free'] ?? 0) > 0 && ($room['status'] ?? '') !== 'Maintenance';
    }

    /** All announcements, newest first. */
    private function announcements(): array
    {
        $ann = array_reverse($this->list('ann'));
        // Pinned first, then newest first.
        usort($ann, fn($x, $y) => ((($y['pin'] ?? '') === 'yes') <=> (($x['pin'] ?? '') === 'yes')) ?: strcmp((string)($y['date'] ?? ''), (string)($x['date'] ?? '')));
        return $ann;
    }

    private function activeStays(string $roomId): array
    {
        return array_values(array_filter($this->list('allocs'), fn($a) => $a['room'] === $roomId && $this->isActive($a)));
    }

    private function guestsIn(string $roomId): int
    {
        return count(array_filter($this->list('allocs'), fn($a) => $a['room'] === $roomId && $a['status'] === 'Checked In'));
    }

    // ----- Double-booking rules -----
    // A unit can hold one stay per night. Two stays clash when they share a night: a.in < b.out and b.in < a.out
    // (the check-out day is free for the next guest). Reserved and Checked In stays hold their unit; a guest
    // still checked in after the planned check-out keeps it until they are checked out.

    /** The nights a stay holds its unit, as [first night, day after the last night]. */
    private function holdSpan(array $a): array
    {
        $in = (string)$a['in'];
        $out = (string)$a['out'];
        if (($a['status'] ?? '') === 'Checked In') {
            $today = $this->day(0);
            // Past the check-out date and not checked out: still in the unit tonight. (Leaving today frees
            // tonight for the next guest; their check-in waits until this guest is checked out.)
            if ($out < $today) $out = $this->day(1);
            if ($in > $today) $in = $today;          // checked in early: in the unit from today
        }
        return [$in, $out];
    }

    /** Does this active stay hold its unit on any night of [in, out)? */
    private function holdsNights(array $a, string $in, string $out): bool
    {
        if (!$this->isActive($a)) return false;
        [$s, $e] = $this->holdSpan($a);
        return $s < $out && $in < $e;
    }

    /**
     * Unit letters of a room that are free on every night of [in, out) (A, B, ...).
     * $skip: a stay id to ignore (the stay being checked in itself).
     */
    private function freeUnits(array $room, string $in, string $out, string $skip = '', ?array $allocs = null): array
    {
        $used = [];
        foreach ($allocs ?? $this->list('allocs') as $a) {
            if ($a['room'] !== $room['id'] || ($a['id'] ?? '') === $skip) continue;
            if ($this->holdsNights($a, $in, $out)) $used[(string)$a['bed']] = true;
        }
        $free = [];
        for ($i = 0; $i < min(26, (int)$room['beds']); $i++) {
            if (!isset($used[chr(65 + $i)])) $free[] = chr(65 + $i);
        }
        return $free;
    }

    /** Units free tonight (what the guest page and the room cards show). */
    private function freeBeds(array $room, ?array $allocs = null): array
    {
        return $this->freeUnits($room, $this->day(0), $this->day(1), '', $allocs);
    }

    /** An active stay of this tenant that shares a night with [in, out), or null. */
    private function guestClash(string $tid, string $in, string $out): ?array
    {
        foreach ($this->list('allocs') as $a) {
            if (($a['tid'] ?? '') === $tid && $this->holdsNights($a, $in, $out)) return $a;
        }
        return null;
    }

    /** "DMR-002 (Deluxe Mixed Room), Dec 3 → Dec 5" for clash messages. */
    private function stayWhere(array $a): string
    {
        $d = fn($x) => date('M j', strtotime((string)$x) ?: time());
        return $this->unitLabel((string)$a['room'], (string)$a['bed']) . ', ' . $d($a['in']) . ' → ' . $d($a['out']);
    }

    /** Phone or email in a comparable form: lower-case email, or the last 10 digits of a phone number. */
    private function contactKey(string $c): string
    {
        $c = strtolower(trim($c));
        if (str_contains($c, '@')) return $c;
        $digits = preg_replace('/\D+/', '', $c);
        return strlen($digits) > 10 ? substr($digits, -10) : $digits;
    }

    private function nights(string $in, string $out): int
    {
        $a = \DateTimeImmutable::createFromFormat('!Y-m-d', $in);
        $b = \DateTimeImmutable::createFromFormat('!Y-m-d', $out);
        if (!$a || !$b) return 1;
        return max(1, (int)$a->diff($b)->format('%r%a'));
    }

    /** n nights; with a monthly rate, every 30 nights cost mrate and the leftover nights at most one more mrate. */
    private function stayAmount(array $room, string $in, string $out): float|int
    {
        $n = $this->nights($in, $out);
        $rate = $this->num($room['rate'] ?? 0);
        $mrate = $this->num($room['mrate'] ?? 0);
        if ($mrate > 0 && $n >= 30) {
            // Leftover nights never cost more than one more month.
            return intdiv($n, 30) * $mrate + min(($n % 30) * $rate, $mrate);
        }
        return $n * $rate;
    }

    private function stayDesc(array $room, string $in, string $out, string $bed): string
    {
        $n = $this->nights($in, $out);
        return 'Stay ' . $in . ' → ' . $out . ' (' . $n . ' ' . ($n === 1 ? 'night' : 'nights') . ') · ' . $this->unitCode($room, $bed) . ' (' . $room['name'] . ')';
    }

    private function dueByTenant(array $bills): array
    {
        $due = [];
        foreach ($bills as $bill) {
            $tid = (string)($bill['tid'] ?? '');
            if ($tid !== '' && $bill['status'] === 'Unpaid') {
                $due[$tid] = ($due[$tid] ?? 0) + $this->num($bill['amt'] ?? 0);
            }
        }
        return $due;
    }

    private function tenantDue(string $tid): float|int
    {
        return $tid === '' ? 0 : ($this->dueByTenant($this->list('bills'))[$tid] ?? 0);
    }

    private function roomLabel(string $roomId): string
    {
        return $this->get('rooms', $roomId)['name'] ?? $roomId;
    }

    private function money(mixed $amount): string
    {
        $cur = $this->kvGet('settings')['cur'] ?? '₱';
        return $cur . number_format((float)$amount, 2);
    }

    /** Refuses (403) when a restricted role changes a field it may not touch. */
    private function refuseOtherChanges(array $old, array $clean, array $allowed, string $message): void
    {
        foreach ($clean as $k => $x) {
            if (in_array($k, $allowed, true)) continue;
            $before = $old[$k] ?? '';
            $same = in_array($k, $this->numeric, true) ? (float)$before == (float)$x : (string)$before === (string)$x;
            if (!$same) $this->fail(403, $message);
        }
    }

    /** Validates and trims whitelisted fields present in the body. */
    private function clean(string $c, array $o, array $fields): array
    {
        $v = [];
        foreach ($fields as $k) {
            if (!array_key_exists($k, $o)) continue;
            $x = $o[$k];
            if (in_array($k, $this->numeric, true)) {
                if ($x === '' && ($k === 'mrate' || $k === 'size')) $x = 0;
                if (!is_numeric($x) || (float)$x < 0 || (float)$x > 1e7) $this->fail(400, $k . ' must be a valid number');
                $x = 0 + $x;
                // Money is kept in whole centavos so stored, shown and summed amounts always agree.
                if ($k === 'amt') $x = round($x, 2);
            } else {
                if (!is_scalar($x) && $x !== null) $this->fail(400, 'Invalid ' . $k);
                $x = $this->str($x, in_array($k, $this->longText, true) ? 2000 : 200);
                $en = $this->enum[$c . '.' . $k] ?? null;
                if ($en && !in_array($x, $en, true)) $this->fail(400, 'Invalid ' . $k);
            }
            $v[$k] = $x;
        }
        return $v;
    }

    /** Accepts a client-made id (the UI may create ids) when it is safe and unused. */
    private function newId(string $c, array $b, string $prefix): string
    {
        $id = (string)($b['id'] ?? '');
        if (preg_match('/^[A-Za-z0-9-]{3,24}$/', $id) && !$this->get($c, $id)) return $id;
        return $this->uid($prefix);
    }

    private function mustGet(string $c, string $id): array
    {
        return $this->get($c, $id) ?? $this->fail(404, 'Not found');
    }

    private function validDate(string $s): bool
    {
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $s);
        return $d && $d->format('Y-m-d') === $s;
    }

    /** Runs $fn in a transaction; rolls back on any error. */
    /**
     * Runs $fn as one transaction. BEGIN IMMEDIATE takes the write lock before anything is read, so two
     * bookings sent at the same moment run one after the other: the second one sees the first and is refused
     * instead of both taking the same unit. (A nested call joins the outer transaction.)
     */
    private int $txDepth = 0;

    private function tx(callable $fn): mixed
    {
        if ($this->txDepth > 0) return $fn();
        $this->db->simpleQuery('BEGIN IMMEDIATE');
        $this->txDepth = 1;
        try {
            $result = $fn();
            $this->db->simpleQuery('COMMIT');
            return $result;
        } catch (Throwable $e) {
            $this->db->simpleQuery('ROLLBACK');
            throw $e;
        } finally {
            $this->txDepth = 0;
        }
    }

    // ------------------------------------------------------------------
    // Auth helpers
    // ------------------------------------------------------------------

    private function authenticatedUser(): ?array
    {
        $h = $this->request->getHeaderLine('Authorization');
        if (!preg_match('/^Bearer\s+(.+)$/i', $h, $m)) return null;
        $p = $this->verifyToken($m[1]);
        // Old guest (tenant) accounts count as not signed in.
        return $p ? $this->one("SELECT * FROM users WHERE id=? AND active=1 AND role<>'tenant'", [(string)$p['sub']]) : null;
    }

    private function requireUser(): array
    {
        if (!$this->user) $this->fail(401, 'Please sign in');
        return $this->user;
    }

    private function requireRole(array $roles): array
    {
        $u = $this->requireUser();
        if (!in_array($u['role'], $roles, true)) $this->fail(403, 'You do not have permission to do that');
        return $u;
    }

    private function token(string $id): string
    {
        $head = $this->b64(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $body = $this->b64(json_encode(['sub' => $id, 'exp' => time() + 3600]));
        $msg = $head . '.' . $body;
        return $msg . '.' . $this->b64(hash_hmac('sha256', $msg, $this->secret, true));
    }

    private function verifyToken(string $token): ?array
    {
        $x = explode('.', $token);
        if (count($x) !== 3) return null;
        $msg = $x[0] . '.' . $x[1];
        if (!hash_equals(hash_hmac('sha256', $msg, $this->secret, true), $this->unb64($x[2]))) return null;
        $p = json_decode($this->unb64($x[1]), true);
        return is_array($p) && isset($p['sub']) && ($p['exp'] ?? 0) > time() ? $p : null;
    }

    private function b64(string $s): string
    {
        return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
    }

    private function unb64(string $s): string
    {
        return base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4)) ?: '';
    }

    private function publicUser(array $u): array
    {
        return [
            'id' => $u['id'], 'name' => $u['name'], 'username' => (string)($u['username'] ?? ''), 'email' => $u['email'], 'role' => $u['role'],
            'phone' => (string)($u['phone'] ?? ''), 'theme' => (string)($u['theme'] ?? 'system'),
            'density' => (string)($u['density'] ?? 'default'), 'textsize' => (string)($u['textsize'] ?? 'normal'),
            'avatar' => (string)($u['avatar'] ?? ''), 'created' => (string)($u['created'] ?? ''),
        ];
    }

    private function addUser(string $name, string $email, string $username, string $role, string $pw, string $phone = ''): string
    {
        $id = $this->uid('U');
        $this->db->query('INSERT INTO users(id,name,email,username,role,salt,hash,phone,created) VALUES(?,?,?,?,?,?,?,?,?)', [
            $id, $name, strtolower($email), strtolower($username), $role, bin2hex(random_bytes(16)), password_hash($pw, PASSWORD_DEFAULT), $phone, gmdate('c'),
        ]);
        return $id;
    }

    /** 3–30 characters: lowercase letters, digits, . _ - and starting with a letter or digit. */
    private function usernameOk(string $u): bool
    {
        // \z, not $: $ would also accept a trailing newline.
        return (bool)preg_match('/^[a-z0-9][a-z0-9._-]{2,29}\z/', $u);
    }

    private function emailOk(string $e): bool
    {
        return strlen($e) <= 120 && filter_var($e, FILTER_VALIDATE_EMAIL) !== false;
    }

    private function pwOk(string $p): bool
    {
        return strlen($p) >= 8 && strlen($p) <= 100 && preg_match('/[a-z]/i', $p) && preg_match('/\d/', $p);
    }

    /** The caller's IP; behind a trusted proxy (TRUST_PROXY=1) the first X-Forwarded-For address. */
    private function clientIp(): string
    {
        $ip = $this->request->getIPAddress();
        if (getenv('TRUST_PROXY') === '1') {
            $forwarded = explode(',', $this->request->getHeaderLine('X-Forwarded-For'));
            $ip = trim($forwarded[0]) ?: $ip;
        }
        return $ip;
    }

    /** Allows at most $max requests per client IP in $window seconds for a bucket (429 otherwise). */
    private function limit(string $bucket, int $max, int $window): void
    {
        if ($this->overLimit($bucket, $max, $window)) $this->fail(429, self::TOO_MANY);
        $this->hit($bucket);
    }

    /** True when this IP already used up the bucket. Also prunes this bucket's expired rows. */
    private function overLimit(string $bucket, int $max, int $window): bool
    {
        $k = $bucket . '|' . $this->clientIp();
        $since = time() - $window;
        $this->db->query('DELETE FROM hits WHERE k=? AND t<?', [$k, $since]);
        return (int)($this->one('SELECT COUNT(*) n FROM hits WHERE k=? AND t>=?', [$k, $since])['n'] ?? 0) >= $max;
    }

    /** Records one request of this IP in a bucket (and drops rows older than a day). */
    private function hit(string $bucket): void
    {
        $now = time();
        $this->db->query('DELETE FROM hits WHERE t<?', [$now - 86400]);
        $this->db->query('INSERT INTO hits(k,t) VALUES(?,?)', [$bucket . '|' . $this->clientIp(), $now]);
    }

    private function checkAuthLimit(): void
    {
        $ip = $this->clientIp();
        $now = time();
        $this->db->query('DELETE FROM auth_attempts WHERE t < ?', [$now - 600]);
        $n = (int)($this->one('SELECT COUNT(*) n FROM auth_attempts WHERE ip=? AND t>=?', [$ip, $now - 600])['n'] ?? 0);
        $this->db->query('INSERT INTO auth_attempts(ip,t) VALUES(?,?)', [$ip, $now]);
        if ($n >= 30) $this->fail(429, 'Too many attempts. Please wait a few minutes.');
    }

    /** Stops an admin from removing, disabling or demoting themselves or the last active admin. */
    private function guard(array $target, array $me): void
    {
        $n = (int)($this->one("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1")['n'] ?? 0);
        if ($target['id'] === $me['id'] || ($target['role'] === 'admin' && (int)$target['active'] === 1 && $n <= 1)) {
            $this->fail(400, 'You cannot remove, disable or demote this account');
        }
    }

    // ------------------------------------------------------------------
    // Low-level storage helpers
    // ------------------------------------------------------------------

    private function num(mixed $x): float|int
    {
        return is_numeric($x) ? 0 + $x : 0;
    }

    private function str(mixed $x, int $max): string
    {
        return mb_substr(trim((string)$x), 0, $max);
    }

    /** A request value as text; anything that is not a string or number (e.g. an array) counts as empty. */
    private function text(mixed $x): string
    {
        return is_string($x) || is_int($x) || is_float($x) ? (string)$x : '';
    }

    private function uid(string $p): string
    {
        return $p . strtoupper(bin2hex(random_bytes(4)));
    }

    private function day(int $n): string
    {
        return date('Y-m-d', strtotime(($n >= 0 ? '+' : '') . $n . ' days'));
    }

    private function stamp(): string
    {
        return date('Y-m-d H:i');
    }

    private function one(string $sql, array $bind = []): ?array
    {
        $r = $this->db->query($sql, $bind)->getRowArray();
        return $r ?: null;
    }

    private function all(string $sql, array $bind = []): array
    {
        return $this->db->query($sql, $bind)->getResultArray();
    }

    private function list(string $c): array
    {
        $out = [];
        foreach ($this->all('SELECT id,json FROM docs WHERE col=? ORDER BY rowid', [$c]) as $r) {
            $out[] = array_merge(json_decode($r['json'], true) ?: [], ['id' => $r['id']]);
        }
        return $out;
    }

    private function get(string $c, string $id): ?array
    {
        $r = $this->one('SELECT json FROM docs WHERE col=? AND id=?', [$c, $id]);
        return $r ? array_merge(json_decode($r['json'], true) ?: [], ['id' => $id]) : null;
    }

    private function put(string $c, string $id, array $v): void
    {
        unset($v['id']);
        $this->db->query('INSERT INTO docs(col,id,json) VALUES(?,?,?)', [$c, $id, json_encode($v, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)]);
    }

    private function set(string $c, string $id, array $v): void
    {
        unset($v['id']);
        $this->db->query('UPDATE docs SET json=? WHERE col=? AND id=?', [json_encode($v, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), $c, $id]);
    }

    private function del(string $c, string $id): void
    {
        $this->db->query('DELETE FROM docs WHERE col=? AND id=?', [$c, $id]);
    }

    private function kvGet(string $k): ?array
    {
        $r = $this->one('SELECT v FROM kv WHERE k=?', [$k]);
        $v = $r ? json_decode($r['v'], true) : null;
        return is_array($v) ? $v : null;
    }

    private function kvSet(string $k, array $v): void
    {
        $this->db->query('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', [$k, json_encode($v, JSON_UNESCAPED_UNICODE)]);
    }

    /** Writes an activity log row with the actor's role ('system' / 'guest' when nobody is signed in). */
    private function log(string $u, string $m, ?string $role = null): void
    {
        $role ??= $this->user['role'] ?? 'guest';
        $this->db->query('INSERT INTO logs(t,u,m,r) VALUES(?,?,?,?)', [gmdate('c'), mb_substr($u, 0, 80), mb_substr($m, 0, 300), $role]);
    }

    private function fail(int $status, string $message): never
    {
        throw new ApiFailure($status, $message);
    }
}

class ApiFailure extends \RuntimeException
{
    public function __construct(public int $status, string $message)
    {
        parent::__construct($message);
    }
}
