# Security

## Accounts and sign-in

- **Library**: Better Auth with the Prisma adapter. Orbit doesn't implement its own session protocol.
- **Registration disabled** (`emailAndPassword.disableSignUp`). There is no public sign-up or setup endpoint.
- **First account (bootstrap)**: `npm run admin:invite -- --email you@example.com` runs on a machine with direct database access (it reads `DATABASE_URL_UNPOOLED`). It issues one single-use claim link and refuses to run once any user exists.
  - The link carries a 256-bit random token in the URL **fragment** (`/claim#…`). Browsers never send fragments to the server, so the token stays out of server, proxy and analytics logs. The page strips it from the address bar right away.
  - Only the SHA-256 of the token is stored (`verification` table, identifier `orbit-bootstrap:<email>`), with an expiry (default 24 h, max 72 h). Issuing a new link revokes the previous one.
  - On submit, `/claim` looks up the hash before doing any password hashing. Then one `Serializable` transaction consumes the invite, checks that zero users exist, creates the account and deletes all remaining invites. Replays, expired links and concurrent claims all fail. Once an account exists, bootstrap is permanently closed (the page shows "Setup is complete" and the CLI exits with code 3).
  - The new owner is signed in with a freshly created session, so no pre-existing session is reused.
  - `npm run admin:invite -- --revoke` deletes any outstanding link.
- **Password hashing**: Argon2id via `@node-rs/argon2` (19 MiB memory, t=2, p=1; OWASP minimums), plugged into Better Auth's `password.hash/verify`. Minimum length is 12.
- **Generic errors**: sign-in always returns "Incorrect email or password".
- **Rate limiting** (stored in Postgres, so it holds across serverless instances): 5 sign-in attempts per IP per 15 min, 5 TOTP or backup-code attempts per 15 min, 3 reset requests per hour, and 60 requests/min elsewhere on the auth API. Verified in production: the 6th attempt returns HTTP 429.
- **MFA**: optional TOTP with backup codes (Better Auth `twoFactor`), managed at Settings → Security.
- **Password change** revokes all other sessions. **Password reset** (needs email configured) uses 30-minute single-use tokens and revokes all sessions.

## Sessions

- Opaque session tokens stored in the `session` table; every request is validated against the database (cookie cache disabled), so revocation is immediate.
- Cookies: `HttpOnly`, `Secure` in production (`__Secure-` prefix), `SameSite=Lax`.
- **Idle expiry**: `SESSION_IDLE_DAYS` (default 14), rolling, refreshed at most daily.
- **Absolute expiry**: `SESSION_ABSOLUTE_DAYS` (default 60) since sign-in, enforced in `getCurrentSession()`, which deletes the session when exceeded. It runs on every page, server action and Orbit API route. Better Auth's own `/api/auth/*` endpoints don't run that check, so an over-cap session could still call e.g. change-password until the next page load deletes it.
- **Rotation**: every sign-in creates a new session token. Pre-auth tokens are never upgraded, which prevents fixation. Password changes rotate and revoke the others.
- **Revocation UI**: Settings → Security lists active sessions (device, IP, created, last active). You can revoke one or all others. Session tokens never reach the browser in that list.
- "Keep me signed in" off gives a browser-session cookie.

## CSRF and request integrity

- Better Auth rejects cross-origin POSTs (verified in production: `INVALID_ORIGIN`, HTTP 403).
- Next.js server actions enforce same-origin. The push-subscription route checks `Origin`.
- OAuth uses a 256-bit `state` (stored hashed, single use, 10-minute TTL, bound to the signed-in user) plus PKCE S256.

## Authorization and data isolation

- `proxy.ts` only does an optimistic redirect. Real checks run server-side: every page, server action and route handler calls `requireUser()`.
- Every query filters by `userId`. Mutations use `updateMany`/`deleteMany` with `{ id, userId }`, so a guessed id belonging to someone else is a no-op. Linked ids (course, assignment, event) are ownership-checked before linking.
- Externally owned records (LMS, Google) are read-only. Provider attendance can't be edited or deleted from the UI.
- Covered by tests: `tests/integration/sync.test.ts` (isolation) and `tests/e2e/app.spec.ts` ("another user's data is not reachable").

## Integration credentials (vault)

- AES-256-GCM with a random 96-bit IV per value and AAD bound to `connectionId:kind`, so ciphertext can't be swapped between rows.
- Key: `ORBIT_VAULT_KEY` (32 random bytes, base64), with a version stored per row.
- **Rotation**: set `ORBIT_VAULT_KEY_PREVIOUS` to the old key, `ORBIT_VAULT_KEY` to the new one, and bump `ORBIT_VAULT_KEY_VERSION`. Rows decrypt with either key and re-encrypt with the new key on the next write (token refresh, reconnect).
- Stored kinds: Google refresh/access tokens, the LMS calendar URL (it contains an auth token), the LMS web-service token.
- Never stored client-side and never logged. Disconnect deletes them; for Google, Orbit also calls Google's revoke endpoint.
- **LMS**: the password is used once to get a Moodle token and never stored.
- **Qalam**: Qalam has no token flow, so the student's Qalam login is stored in the vault (`qalam_login`, AES-256-GCM, bound to the connection by AAD) only after they tick an explicit consent box that states the risk. The session cookie is stored the same way (`session_cookie`) so Orbit signs in only when Qalam's session expires. The password is sent only to `https://qalam.nust.edu.pk/web/login`, never through a redirect, never logged and never returned to the browser. Disconnect deletes both.

## Sign in with NUST

- Open to any NUST student (switch off with `ORBIT_NUST_SIGNIN=off`). Only logins shaped like a NUST login (an `*.edu.pk` email, or a bare username/CMS id) are sent to Qalam; anything else is rejected first.
- Each student gets their own account and their own encrypted Qalam login. Because Orbit now holds many students' NUST passwords (encrypted), the vault key (`ORBIT_VAULT_KEY`) and database access are the most sensitive secrets of the deployment.
- Brute force: a login is locked for 15 minutes after `AUTH_SIGNIN_RATE_MAX` (5) wrong passwords; a looser per-network cap (30) still stops someone trying many logins. Failures are logged with a hash of the login, never the typed email.
- The password is verified by Qalam's own login. On success Orbit stores an Argon2id hash as the account password (so sign-in still works while Qalam is down) and, with the consent checkbox, the encrypted login for background sync (see the vault section).
- Failed attempts are audited (`auth.nust.failed`). TOTP 2FA still applies after NUST verification.

## Logging and audit

- `src/server/log.ts` emits JSON and redacts keys matching token, secret, password, cookie, authorization… and token-shaped values (Google tokens, `Bearer`, `authtoken=`, `wstoken=`, `code=`).
- `AuditEvent` records sign-ins, setup, session revocations, integration connect/disconnect/re-auth and data exports. It is visible at Settings → Security.
- `/api/health` returns only `status`, `database` and `time`.

## Untrusted content

- Email subjects and snippets are rendered as plain text. Detection uses keyword patterns only and never executes or follows instructions in email. Detected items are suggestions.
- Notes render Markdown through `react-markdown` without raw HTML.

## HTTP hardening

HSTS (2 years, preload), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, a restrictive `Permissions-Policy`, COOP, `poweredByHeader` off, and `robots: noindex`.

## Recovery: locked out without email configured

With database access (Neon console or `psql "$DATABASE_URL_UNPOOLED"`):

```sql
-- 1) Revoke all sessions
DELETE FROM "session";
-- 2) Remove 2FA if the authenticator is lost
UPDATE "user" SET "twoFactorEnabled" = false; DELETE FROM "twoFactor";
```

To reset the password, generate an Argon2id hash locally:

```bash
node -e "require('@node-rs/argon2').hash(process.argv[1],{algorithm:2,memoryCost:19456,timeCost:2,parallelism:1}).then(console.log)" 'new-long-password'
```

```sql
UPDATE "account" SET password = '<hash>' WHERE "providerId" = 'credential';
```

Configure `RESEND_API_KEY` + `EMAIL_FROM` to use the normal reset flow instead.

## Reporting

This is a personal project. Report issues privately to the repository owner.
