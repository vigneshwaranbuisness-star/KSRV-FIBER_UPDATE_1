# KSR FIBER

Cable TV billing and subscriber management portal (Admin / Employee / Client) with backend-enforced authentication and role-based access control.

## Secure installation

```bash
npm install
cp .env.example .env
```

Edit `.env` and set a strong `KSR_AUTH_SECRET` (minimum 32 characters) before production use.

### Required environment variables

| Variable | Required | Purpose |
|---|---|---|
| `KSR_AUTH_SECRET` | **Yes in production** | HMAC secret for signed auth tokens (min 32 chars) |
| `NODE_ENV` | Recommended | `production` disables auto-generated local secrets |
| `KSR_DB_PATH` | Optional | Custom path to `db.json` |
| `KSR_LOGIN_RATE_LIMIT_PATH` | Optional | Persistent login rate-limit store |
| `KSR_ADMIN_BOOTSTRAP_SECRET` / `KSR_ADMIN_BOOTSTRAP_PASSWORD` | One-time | First Admin password bootstrap |
| `PORT` | Optional | Backend port when running `server/index.js` (default `3001`) |

### Start (development)

```bash
npm run dev
```

Vite serves the UI and mounts the API middleware. Do not rely on username-only login.

## Initial Admin setup

Existing databases may contain Admin / Employee / Client records **without** password hashes. Those accounts cannot log in until a password is initialized.

### Option A — CLI bootstrap (recommended)

```bash
# PowerShell
$env:KSR_ADMIN_BOOTSTRAP_PASSWORD="YourStrongPass1!"
node server/scripts/setup-admin-password.mjs

# bash
KSR_ADMIN_BOOTSTRAP_PASSWORD='YourStrongPass1!' node server/scripts/setup-admin-password.mjs
```

Optional flags: `--username ksr.owner` `--db path/to/db.json` `--force` (overwrite existing hash).

Clear `KSR_ADMIN_BOOTSTRAP_PASSWORD` from the environment after setup.

### Option B — API bootstrap

1. Set `KSR_ADMIN_BOOTSTRAP_SECRET` (or `KSR_ADMIN_BOOTSTRAP_PASSWORD`) in the environment.
2. Call:

```http
POST /api/auth/set-password
{
  "username": "ksr.owner",
  "bootstrapSecret": "<same value as env>",
  "newPassword": "YourStrongPass1!"
}
```

Bootstrap only works for an Admin account that does not yet have a usable password hash.

## Employee and Client password provisioning

Admin (Owner) options:

1. **On create** — send `initialPassword` when creating an Employee (`POST /api/employees`) or Client (`POST /api/clients`). The password is hashed server-side and never returned.
2. **Admin set password** — `POST /api/auth/admin/set-password` with `{ "accountType": "employee"|"client"|"admin", "accountId": "...", "newPassword": "..." }`.
3. **One-time setup token** — `POST /api/auth/admin/create-setup-token` returns a short-lived token once. The user completes `POST /api/auth/set-password` with `{ username, setupToken, newPassword }`.

Password rules (creation / change / reset):

- 10–128 characters
- At least one uppercase, lowercase, number, and special character
- Not only spaces
- Not identical to username or CRF ID

## Password change

Authenticated users:

```http
POST /api/auth/change-password
{
  "currentPassword": "...",
  "newPassword": "..."
}
```

On success, credential version increments (old tokens stop working) and Employee sessions are revoked. Sign in again.

The Profile page in the UI supports this flow for all roles.

## Password recovery

There is **no** public reset based only on username or CRF ID.

- Employees / Clients: contact the KSR FIBER Admin for an authorized reset or setup token.
- Admin: use the protected CLI bootstrap with `--force`, or an authenticated Admin password set if another Admin exists.

Forgot Password in the UI instructs users to contact Admin.

## Database migration

On first load after this security upgrade, the server creates a one-time file backup of `db.json` beside the database (marker: `.password-migration-backed-up`).

Migration:

- Does **not** invent or assign default passwords
- Does **not** delete customers, employees, payments, assignments, reports, or expenses
- Is repeatable and will not overwrite existing valid password hashes
- Strips any legacy plaintext `password` fields if present

Accounts without `passwordHash` are denied login until initialized.

## Production authentication secret

1. Generate a long random secret (48+ bytes hex recommended).
2. Set `KSR_AUTH_SECRET` in the production environment (not in source control).
3. Set `NODE_ENV=production`.
4. Do **not** rely on `server/data/.secret` in production — the server refuses to auto-generate a production secret.

### Secret rotation

1. Choose a new `KSR_AUTH_SECRET`.
2. Restart all server instances with the new secret.
3. All previously issued tokens become invalid immediately — users must sign in again.
4. If `server/data/.secret` or any secret may have been committed or exposed historically, treat it as compromised: rotate now. Removing a secret from the latest Git commit alone does **not** invalidate an exposed secret.

## Login behaviour

```http
POST /api/auth/login
{ "username": "registered_username", "password": "user_password" }
```

- Exact Admin username, Employee username/ID, or full Client CRF ID only
- No username substring fallbacks (`emp`, `owner`, `ksr`, `crf`, partial CRF)
- Password verified with scrypt + timing-safe compare
- Employee login-blocking, session tracking, and monitoring preserved
- Persistent rate limiting by account identifier and source IP
- Generic `401` message: `Invalid username or password.`

## Test commands

```bash
npm test
npm run test:auth
npm run build
```

Tests use temporary databases and test-only secrets. Never put production credentials in automated tests.

## Security notes

- Passwords are stored only as scrypt-encoded hashes (algorithm + params + salt + hash)
- API responses strip `password`, `passwordHash`, salts, and reset/setup token material
- Auth tokens are HMAC-SHA256 signed, 7-day lifetime, bound to credentials version
- Do not store passwords in `localStorage` / `sessionStorage` (session stores token + public user only)
