# Codk7 — UTAS Smart Academic Advising System

A bilingual (Arabic/English) React, TypeScript, Hono and SQL academic-advising portal for UTAS Nizwa. Authentication, authorization, sessions, academic records, messaging, advisor notes, settings and AI context are enforced on the backend. It runs as one Node.js web service (deployed on **Render**) that serves the built React app and the API under `/api/*`.

The repository contains **synthetic data only**: invented names, IDs and e-mail addresses in `database/dataset.ts`, so no real student or staff record is stored in source control.

## Requirements

- Node.js 22.13 or newer, npm
- Production: a PostgreSQL database (for example Neon) reachable through `DATABASE_URL`
- Development: nothing else; a local SQLite file is created automatically

## Install and run (development)

```bash
npm ci
npm run dev
```

`npm run dev` starts the API (Node + SQLite, port 3001) and the Vite dev server with hot reload (port 5173) together. Open `http://localhost:5173`; Vite proxies `/api` to the API, so the browser sees one origin. The first run builds `database.sqlite` and writes the initial passwords of the 16 seeded accounts to `initial-credentials.local.txt` (git-ignored). Read it, sign in, and delete it. Every account must change its password at first sign-in.

Do not open `index.html` directly; the application requires its backend API.

## Accounts and credentials

The seed creates 1 System Admin, 1 Registrar Admin, 1 Student Affairs Admin, 5 Advisors and 8 Students.

- **Identity and credentials are separate.** An account's `id`, `name`, `email` and `role` are immutable at runtime (database triggers enforce it). Its password is a credential and can change.
- **No credentials are stored in source.** Initial passwords are produced when the database is created: from `SEED_INITIAL_PASSWORD` (minimum 12 characters, letter + digit + symbol) or, in development when it is empty, random per-account passwords written to `initial-credentials.local.txt`. In production `SEED_INITIAL_PASSWORD` is required.
- **Forced change at first sign-in.** Until the password is changed, the session can only read `/api/me` and change the password.
- **Password change** always requires the current password and ends the account's other sessions.
- **Admin reset (System Admin).** Generates a random temporary password, shown once in the response, and forces a change.
- **Disable instead of delete.** A System Admin can disable and re-enable accounts (never the last active System Admin, never their own account). A disabled account cannot sign in and its sessions stop working.
- Passwords are stored as salted scrypt hashes (N = 2^17 by default). Older, cheaper hashes still verify.
- Failed sign-ins are answered after an escalating delay (the first few are free); there is no hard lock, so someone else's guesses cannot lock a user out.

## Roles and authorization

- **System Admin:** system settings, account administration, audit log, institution-wide records and reporting.
- **Registrar Admin:** student academic-record workflows, curriculum data, advisor assignments, read-only staff roster.
- **Student Affairs Admin:** institution statistics and student-affairs views without settings, staff-roster or record-mutation access.
- **Advisor:** only assigned students, advising notes, permitted academic information and messages.
- **Student:** only the signed-in student's own academic information, assigned-advisor communication and self-service actions.

Authorization is checked on the backend for every protected route. Client-side navigation is not a security boundary.

## Audit log and AI privacy

- **Audit log.** Sensitive operations (sign-ins, password changes/resets, account enable/disable, settings, student record and advisor changes, AI consent) write a row to the append-only `audit_log` table inside the same transaction as the change. A System Admin can read it at `GET /api/admin/audit` and in the System Admin overview. Passwords and message text are never recorded. Failed sign-ins are throttled and logged to the server console, not to the table.
- **AI assistant.** The assistant needs explicit consent: the question and a summary of the academic data available to the account are sent to Google Gemini. Consent can be withdrawn at any time, which also deletes the user's stored conversations. Conversations are deleted automatically after 90 days (hourly in-process job), and each user is limited to 40 AI requests per UTC day (beyond that the local fallback answers without calling Gemini).

## Environment

Copy `.env.example` to `.env.local` for development overrides. Production and tests intentionally ignore `.env.local`.

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `production` enables Secure cookies, HSTS and the trusted-origin check |
| `DATABASE_URL` | PostgreSQL connection string; when empty, SQLite is used (development only) |
| `DATABASE_PATH` | SQLite file for development (`.db`, `.sqlite`, `.sqlite3`) |
| `APP_ORIGIN` | Required in production: the exact public HTTPS origin, used for the same-origin CSRF check |
| `SEED_INITIAL_PASSWORD` | Initial password for seeded accounts (required to seed in production) |
| `TRUST_PROXY` | `true` behind Render's proxy so the client IP is read from `X-Forwarded-For`; `TRUSTED_PROXY_HOPS` sets the number of trusted proxies (default 1) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional AI; the local fallback answers when the key is empty |
| `KEEPALIVE_URL` | Optional self-ping for free instances |
| `PORT` | Port to listen on (Render sets it) |

Never put secrets in variables prefixed with `VITE_`; Vite exposes those to browser code.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | API + Vite together (SQLite) |
| `npm run build` | Production frontend bundle in `dist/` |
| `npm start` | Production server (serves `dist/` and `/api`) |
| `npm run db:ensure` | Create the database if missing, or migrate it in place |
| `npm run db:migrate` | Apply pending migrations (SQLite is backed up first) |
| `npm run db:reset` | Rebuild the local SQLite database |
| `npm run db:reset:postgres` | Seed an empty PostgreSQL database (refuses to overwrite) |
| `npm run db:verify` | Verify schema, accounts, roles and relationships |
| `npm run typecheck` / `npm run lint` | Strict TypeScript / ESLint with accessibility rules |
| `npm run test:unit` | Unit and component tests |
| `npm run test:db` | Seed and verify an isolated database |
| `npm run test:api` | API integration suite on SQLite |
| `npm run test:api:postgres` | The same suite on PostgreSQL (in-process PGlite) |
| `npm run test:dev` | Smoke test of `npm run dev` |
| `npm test` | Main quality gate |

Test databases live in temporary directories and never touch the workspace database.

## Deployment (Render)

`render.yaml` describes one Node web service. Settings:

- Build command `npm ci --include=dev && npm run build`; start command `npm start`; health check `/api/health`.
- `NODE_ENV=production`, `APP_ORIGIN` (the exact `https://…onrender.com` URL), `TRUST_PROXY=true`.
- `DATABASE_URL`: a PostgreSQL database. Render's filesystem is ephemeral, so SQLite is not suitable.
- `SEED_INITIAL_PASSWORD`: the initial password for a first-time seed (min. 12 characters). Remove it afterwards.
- `GEMINI_API_KEY`: optional.

First deployment: with `DATABASE_URL` and `SEED_INITIAL_PASSWORD` set in your shell, run `npm run db:ensure` once. It creates the schema and seeds the accounts. Later schema versions are applied by running `npm run db:migrate` (or `db:ensure`) against the database before deploying the new release. The server never changes the schema on its own.

The server fails closed: in production it exits with status 1 when the database is missing, out of date or was not created by the setup procedure.

### Architecture

- **Backend:** Hono on `@hono/node-server`; security headers and a 64 KB request-body limit apply to every route.
- **Database:** PostgreSQL in production, SQLite in development, behind one small adapter. Grades and GPA are `NUMERIC(3,2)` on PostgreSQL.
- **Frontend:** React 19, Vite 6, Tailwind CSS 4, built to `dist/`.
- **Sessions:** HTTP-only, `SameSite=Strict`, `Secure` in production; stored hashed in the `sessions` table.
- **AI:** Google Gemini with a local fallback engine.

### Database versions

SQLite schema version 8 and PostgreSQL schema version 9. Migrations are forward-only and additive (`database/migrate.ts`). Migrating an older database forces a password change for accounts that predate the credential split.

## Source-data limitations

The project does not invent academic facts missing or conflicting in the supplied source dataset. Known curriculum gaps and conflicts are recorded in `database/dataset.ts` and reported by the seeder and verifier. See `VERIFICATION.md` for the checks.
