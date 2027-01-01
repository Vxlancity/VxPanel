# VxPanel

VxPanel is a free, self-hosted control panel for game servers and applications, built by [Vxlancity](https://github.com/Vxlancity).
Website: [vxlancity.github.io/VxPanel-Website](https://vxlancity.github.io/VxPanel-Website/) · Repository: [Vxlancity/VxPanel](https://github.com/Vxlancity/VxPanel)

> **Status:** this release is the **panel interface** and its real account foundation.
> **Vxwings** (the node daemon that runs and manages game servers) is **not built yet**.
> Nothing in the server area creates, starts, stops or connects a real server.

---

## What is real and what is an interface preview

| Area | Status |
| --- | --- |
| Sign in, sign out, sessions, CSRF protection, login rate limit | **Real** |
| Users: create, edit, suspend, activate, delete, reset password | **Real** |
| Roles: Owner, Admin, Moderator, Support, Member and custom roles | **Real** |
| Team page: change member roles | **Real** |
| Settings: profile, password, API keys, own activity | **Real** |
| Admin: overview, system status, activity log, open registration switch | **Real** |
| Read-only JSON API (`/api/v1/me`, `/api/v1/activity`) with personal API keys | **Real** |
| Dashboard server status, resources | Interface preview (empty, labelled) |
| Servers list, server detail with tabs (Overview, Console, Files, Backups, Settings) | Interface preview (sample servers, clearly marked) |
| Per-server team permissions | Coming soon (needs Vxwings) |

Reports like "Server management is coming soon" and "Not connected" are shown wherever real data
would need Vxwings. No values are invented.

## Stack

- **Node.js 22+**, **Express 4** as the only runtime dependency. No build step.
- Own layout: a narrow icon rail with numbered stops that opens into the full menu over the page
  (no sidebar plus top bar). On small screens a bottom dock replaces it. Panels, cards and primary
  buttons have cut corners; tabs are block switches; each page heading carries its section number.
- Server-rendered HTML with a small progressive-enhancement script (rail menu, confirmations, copy button).
- Small JSON data store (`data/db.json`, written atomically, never committed). No database server needed for this size.
- **scrypt** password hashes, hashed session tokens, hashed API keys.
- Local fonts (Space Grotesk, JetBrains Mono), no CDNs, no trackers, strict Content Security Policy.

## Folder structure

```
server.js                 Entry point (loads .env, starts the HTTP server)
setup.sh                  Server installer (Node 22, dependencies, .env, owner, systemd)
scripts/create-owner.js   Creates or updates the owner account
src/
  app.js                  Express app: security headers, static files, routes, error pages
  config.js               Reads environment variables and .env
  store.js                JSON data store (roles, users, sessions, audit)
  security.js             scrypt hashing, tokens, validation helpers
  rbac.js                 Permission catalog and built-in roles
  session.js              Session cookies, CSRF tokens, request context
  guards.js               Auth, permission and CSRF middleware
  rateLimit.js            In-memory rate limiter
  flash.js                One-time values across a redirect (new API key)
  audit.js                Audit log helper
  auditFormat.js          Audit action labels for the UI
  demoServers.js          Sample servers for the interface preview
  routes/                 auth, dashboard, servers, users, roles (+ team), settings, admin, api
  views/                  HTML templates (layout, pages, partials)
public/
  css/app.css             Panel styles (rail shell, cut-corner panels, website colours)
  js/app.js               Small client script
  fonts/                  Space Grotesk + JetBrains Mono (OFL), licence texts included
  img/                    Logo and favicons
test/                     Tests with the built-in node:test runner
LICENSE                   VxPanel License 1.0 (including section 7, licence key reservation)
.env.example              Environment template
```

## Start locally

Requirements: Node.js 22 or newer and npm.

```bash
npm install
cp .env.example .env            # then set SESSION_SECRET (see below)
npm run create-owner -- --email you@example.com --name "Your Name"
npm start
```

Open <http://localhost:3001>. `create-owner` asks for the password on the terminal (hidden, at least
10 characters). To run without a terminal, pipe it in:

```bash
printf 'a-long-owner-password\n' | npm run create-owner -- --email you@example.com --password-stdin
```

For local development `SESSION_SECRET` may be left empty (a temporary secret is generated and
the panel warns about it). In production the panel refuses to start without a long `SESSION_SECRET`.
Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Run the tests:

```bash
npm test
```

## Install on a server with setup.sh

Supported systems: **Ubuntu 22.04 / 24.04 LTS**, **Debian 11 / 12 / 13**. Run as root.

On any other system (for example Ubuntu 26.04) `setup.sh` asks on the terminal whether to try it
anyway. The default answer is **No**. Only an explicit yes (`y`, `Y`, `yes` or `ja`) continues, with a
warning. This is a **test run**: the system is not supported yet and not everything will work.
Without a terminal (for example in a pipe without input) it stops and installs nothing, unless you
pass `--force-unsupported` (continues with the same test-run warning).

```bash
sudo bash setup.sh
```

The website installer (`install.sh` from the VxPanel website) clones
`https://github.com/Vxlancity/VxPanel.git` into `/opt/vxpanel` and then runs `setup.sh` there.

What `setup.sh` does:

1. Checks the system (Linux, supported Ubuntu/Debian version, systemd, root). On an unsupported
   version it asks before it continues (test run, default No); `--force-unsupported` skips the question.
2. Checks for **Node.js 22**; if it is missing or older, installs Node.js 22 from NodeSource with apt.
3. Installs the npm dependencies (`npm ci --omit=dev`).
4. Creates the system user `vxpanel` (no login shell).
5. Writes `.env` (port, random 96-character `SESSION_SECRET`, `NODE_ENV=production`, cookie settings).
   An existing `.env` is kept.
6. Asks for the **owner e-mail** (default `owner@vxpanel.local`) and **owner password** (at least
   10 characters; leave empty to generate a strong random one, which is printed once).
   An existing active owner is kept, unless `--password-stdin` is given.
7. Creates the owner account with `scripts/create-owner.js` (password stored as scrypt hash).
8. Writes `/etc/systemd/system/vxpanel.service`, enables and starts it, waits until `/login` answers.
9. Prints the URL, the owner e-mail and the service commands.

Options: `--port PORT`, `--email EMAIL`, `--name NAME`, `--password-stdin`, `--force-unsupported`,
`--no-service` (local install without root/systemd, does not start the panel), `-h`.

Every error ends the script with exit code 1 and a clear message. `.env` is created with mode 640,
the data folder with mode 700, both owned by the `vxpanel` service user.

After the install: open the printed URL, allow the port in your firewall, and put the panel behind a
reverse proxy with HTTPS. With `COOKIE_SECURE=auto` the session cookie gets the `Secure` flag as soon
as the request arrives over HTTPS (set `TRUST_PROXY=1` when a local proxy forwards the request).

## Pages

| Path | What it is |
| --- | --- |
| `/login` | Sign in |
| `/register` | Sign up. Only when an owner/admin turns on "Allow open registration". New accounts get the Member role |
| `/` | Dashboard: real account stats and recent activity, server status and resources as clearly marked preview |
| `/servers` | Server list: sample cards labelled "Interface preview" |
| `/servers/:id` | Server detail with tabs `Overview`, `Console`, `Files`, `Backups`, `Settings` (all preview) |
| `/users` | User management (search, create, edit, suspend, delete, reset password) |
| `/roles` | Roles and their permissions; create/edit/delete custom roles |
| `/team` | Team members and their roles; change roles; per-server access preview |
| `/settings` | Profile, password, API keys, own activity |
| `/admin` | Admin overview: counts, system checks, quick actions, recent activity |
| `/admin/users`, `/admin/roles` | User and role management in the admin section |
| `/admin/system` | Real runtime and host data, security status, open registration switch |
| `/admin/audit` | Full activity log with filters (action group, search) |

### Roles and permissions

Built-in roles: **Owner** (rank 100), **Admin** (80), **Moderator** (50), **Support** (30),
**Member** (10). Custom roles sit at rank 20. Permissions are grouped into Panel, Servers, Users,
Roles and team, and Administration.

Rules enforced on every route:

- The Owner role always has every permission and cannot be edited or deleted.
- Owner accounts can only be managed by owners; the last owner account cannot be suspended,
  deleted or moved to another role. Nobody can change their own role.
- You can only manage accounts below your rank and only grant roles and permissions you hold yourself.
- Built-in roles keep their names; their permissions can be adjusted (except Owner).

### Activity log

Recorded actions: sign-in, failed sign-in, sign-out, registration, user create/update/suspend/activate/
delete/password reset/role change, role create/update/delete, profile update, password change,
API key create/revoke, panel settings change. The last 5000 entries are kept.

## API keys

Each user can create personal API keys (shown once, stored as SHA-256 hash, revocable). The current
API is read-only:

```
GET /api/v1/me        -> profile, role, permissions, key name
GET /api/v1/activity  -> your last 50 panel actions
Authorization: Bearer vxp_...
```

Server management endpoints will arrive with Vxwings.

## Screenshots

Screenshots of the interface (desktop and mobile) are kept in the private repository
[Vxlancity/VxPanel-Screenshots](https://github.com/Vxlancity/VxPanel-Screenshots).
Access needs permission on GitHub. They are not part of this public repository.

## Security notes

- Passwords: scrypt (`N=16384, r=8, p=1`, 16-byte random salt, 64-byte key), compared in constant time.
- Sessions: 32-byte random token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` behind HTTPS, `COOKIE_SECURE=auto`),
  7 days lifetime. Only the SHA-256 of the token is stored. Login always creates a new session.
  Password reset, suspension, deletion and password change sign out the affected sessions.
- CSRF: every form sends a signed token bound to the session (or to a signed anonymous cookie before
  login). Requests without a valid token get HTTP 403 and change nothing.
- Login rate limit: 10 attempts per 15 minutes per IP + account, 30 per IP. Registration: 10 per hour per IP.
- Input validation on every form; HTML output is escaped.
- Headers: strict CSP (`default-src 'self'`), `X-Content-Type-Options`, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy`, HSTS when HTTPS. `Cache-Control: no-store` on pages.
- `.env` and `data/` are git-ignored; no secrets are in the repository.

## License and credits

VxPanel License 1.0, see [LICENSE](LICENSE). VxPanel is free of charge; section 7 reserves the right
to add a licence key system in the future. The "Made by Vxlancity and xTobiiLive" watermark links to
<https://github.com/Vxlancity> and must stay. Fonts: Space Grotesk and JetBrains Mono under the SIL
Open Font License 1.1 (`public/fonts/*-OFL.txt`).

## What is next

1. **Vxwings**: node daemon, node registration and health, server create/start/stop/restart.
2. Real dashboard and server data: status, resources, connection details, console stream.
3. File manager, backups and per-server team permissions.
4. Read-write API endpoints for servers and users.
5. Optional: self-service password reset by e-mail, two-factor sign-in.
