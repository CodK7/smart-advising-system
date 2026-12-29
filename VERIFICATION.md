# Verification

This file lists what the automated checks cover and how to run them. Run `npm test` for the main gate; `npm run verify:release` runs the full release sequence.

## Data

- The dataset is synthetic: invented names, IDs and e-mail addresses. No real person's record is stored. The demo passwords are public on purpose (`Login data.pdf`, `database/demo-credentials.ts`).
- Accounts get the demo passwords, or `SEED_INITIAL_PASSWORD` when it is set, when a database is first built. Only salted scrypt hashes are stored. The seeder records the credential mode in `app_metadata`.
- Curriculum gaps and source conflicts are reported by the seeder (`database/dataset.ts`); nothing is invented to fill them.

## Checks and what they cover

| Command | Covers |
|---|---|
| `npm run typecheck`, `npm run lint` | Strict TypeScript; ESLint including React Hooks and JSX accessibility rules |
| `npm run test:unit` | Validation, academic rules, password policy, API client, dashboards (role boundaries, accessibility), pagination, audit/AI privacy rules on SQLite and PostgreSQL, ensure/reset safety, production-server behaviour |
| `npm run test:db` | Builds an isolated database and verifies schema version, credential mode, immutable-identity trigger, roles, relationships and SQLite integrity |
| `npm run test:api` | End-to-end API suite on SQLite: every account signs in; five-role authorization; fixed passwords (change and reset refused); account disable/enable; audit trail; AI consent and withdrawal; security headers; body limit; logout |
| `npm run test:api:postgres` | The same suite on PostgreSQL via PGlite |
| `npm run test:dev` | `npm run dev` starts both processes and `/api/health` answers through Vite |
| `npm run test:production` | Built app served by the production server |

`tests/production-server.test.ts` starts the real server with `NODE_ENV=production` and checks the `Secure; HttpOnly; SameSite=Strict` session cookie on a trusted HTTPS origin, rejection of other origins, HSTS and framing headers on API and non-API routes, rejection of oversized bodies without a `Content-Length`, and a non-zero exit when the database does not validate.

## Not covered

- `npm run test:browser` expects a server that serves the built app and needs Chrome; run it manually.
- Mobile layouts (cards instead of tables, pagination) and contrast changes are covered by component tests and lint rules, not by a pixel review. Check them in a browser at phone width before a release.
- Tables other than the student lists and the account list still scroll horizontally on small screens.
- Student-list pagination is client-side (25 rows per page) over the list the API returns.
