# Development guide

## First run

```powershell
npm ci
npm run dev
```

Use Node.js 22.13 or newer. `npm run dev` runs two processes: the API (Hono on Node with SQLite, port 3001) and Vite (port 5173, hot reload). Vite proxies `/api` to the API without rewriting the `Host` header, so the browser's origin (`http://localhost:5173`) matches the API's same-origin check. `START-HERE.bat` does the same on Windows.

The `predev` step runs `npm run db:ensure`: it creates `database.sqlite` if missing and writes the random initial passwords to `initial-credentials.local.txt` (git-ignored). Read the file, sign in, change the password when asked, then delete the file.

## Database workflow

- `database/dataset.ts` holds the synthetic roster and academic reference data. It contains no passwords or hashes.
- `database/schema.sql` (SQLite) and `database/schema.postgres.sql` (PostgreSQL) are the schemas.
- `database/seed.ts` and `database/postgres-seed.ts` are the supported seeders; initial credentials come from `database/credentials.ts`.
- `database/migrate.ts` holds the forward-only migrations and the schema version constants (`SQLITE_SCHEMA_VERSION`, `POSTGRES_SCHEMA_VERSION`). Changing a schema means: edit both schema files, add a migration step, bump the constant, and keep `scripts/ensure-db.mjs` in sync.
- `database/verify.ts` verifies accounts, roles, relationships, schema metadata and SQLite integrity.

```powershell
npm run db:reset      # rebuild the local SQLite database (stop the server first)
npm run db:migrate    # upgrade an existing database in place (SQLite is backed up first)
npm run db:verify
```

Production resets are refused. Do not add parallel seed files, duplicate user lists or runtime account-creation paths.

Never edit `database.sqlite` by hand. Never commit generated databases, `initial-credentials*.txt`, logs or build output.

## Quality gate

```powershell
npm run typecheck
npm run lint
npm run test:db
npm run test:unit
npm run test:api
npm run test:api:postgres
npm run test:dev
npm run build
npm run test:production
```

`test:api:postgres` runs the same API suite against PostgreSQL using PGlite (PostgreSQL compiled to WebAssembly, a dev dependency), through `tests/pglite-entry.ts`. Use it for any SQL you change: the SQLite and PostgreSQL dialects differ (`ROUND` needs `NUMERIC`, `ORDER BY` inside a `UNION` must use output column names, and so on).

`test:browser` needs Chrome or Chromium (`CHROME_PATH` if not found) and expects a server that serves the built app; it is not part of the default gate.

## Configuration

Copy `.env.example` to `.env.local` only for local development. Shell variables have the highest precedence. Tests and production ignore `.env.local`.

`DATABASE_PATH` accepts only a local file ending in `.db`, `.sqlite` or `.sqlite3`. Set `DATABASE_URL` to a PostgreSQL URL to use PostgreSQL; it takes precedence. `npm run dev` always uses SQLite regardless of `.env.local`.

Production requires `APP_ORIGIN` to be a public HTTPS origin and `SEED_INITIAL_PASSWORD` when seeding. Set `TRUST_PROXY=true` only when a trusted reverse proxy (Render) is in front of the application.

## Where things are

- `server.ts` — routes and middleware (one file by design for now).
- `server/auth.ts` — sessions, login, password lifecycle, account administration.
- `server/audit.ts`, `server/privacy.ts` — audit trail; AI consent, daily limit and retention.
- `server/crypto.ts` — scrypt hashing and password policy.
- `src/` — React app; `tests/` — unit, integration and smoke tests.
