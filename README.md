# Codk7 — UTAS Smart Academic Advising System

A bilingual React, TypeScript, Hono, and PostgreSQL academic-advising application for UTAS Nizwa. Authentication, authorization, sessions, academic records, messaging, advisor notes, settings, and AI context are enforced on the backend. It can be deployed to **Cloudflare Pages** with the API mounted as a Pages Function at `/api/*` and the existing PostgreSQL database (Neon or any hosted provider) accessed via **Cloudflare Hyperdrive**.

## Requirements

- Node.js 22.13 or newer
- npm
- A Cloudflare account (for deployment)
- A PostgreSQL database (Neon, Supabase, RDS, or self-hosted) — the existing Neon database continues to work without changes

## Install and run

```bash
npm ci
npm run build
npm run cf:dev      # Cloudflare Workers local dev (recommended)
# or
npm run dev:node    # Node.js local dev (Hono + @hono/node-server)
# or
npm run dev:frontend # Vite dev server with HMR (proxies /api to wrangler dev)
```

Open `http://localhost:5173` (Vite) or `http://localhost:8787` (Wrangler). Do not open `index.html` directly; the application requires its backend API.

The official login PDF is the only source of truth for accounts and credentials. The database seed contains exactly:

- 1 System Admin
- 1 Registrar Admin
- 1 Student Affairs Admin
- 5 Advisors
- 8 Students

Passwords are stored only as salted scrypt hashes. The application does not display credentials in the UI or documentation.

## Roles and authorization

- **System Admin:** system settings, institution-wide records, official-account oversight (read-only identity), and administrative reporting.
- **Registrar Admin:** student academic-record workflows, curriculum data, advisor assignments, and read-only access to the official staff roster.
- **Student Affairs Admin:** institution statistics and student-affairs views without system-setting, staff-roster, or academic-record mutation access.
- **Advisor:** only assigned students, advising notes, permitted academic information, and messages.
- **Student:** only the signed-in student's own academic information, assigned-advisor communication, and permitted self-service actions.

Authorization is checked on the backend for every protected route. Client-side navigation is not treated as a security boundary.

### Official account immutability

The 16 PDF-defined identities are immutable at runtime: IDs, names, emails, roles, and accounts cannot be changed or deleted through the API, and password rotation is intentionally not exposed. The server validates the complete official account set at startup. Academic records such as major, level, and advisor assignment are separate and may be changed only by System Admin or Registrar Admin.

## Mock behavior

There is no automatic Mock Mode. When the backend cannot be reached, the frontend displays a server connection error. It never silently substitutes mock users or mock data.

## Environment

### Local development (`.env.local`)

Copy `.env.example` to `.env.local` for development overrides. Production intentionally ignores `.env.local`; provide production values through Cloudflare's bindings and secrets.

```env
# Empty for local Node.js dev (uses SQLite). For Cloudflare dev, wrangler.toml
# controls bindings directly; DATABASE_URL is used by the Node.js entry point.
DATABASE_URL=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.6-flash
APP_ORIGIN=http://127.0.0.1:5173
```

### Cloudflare Pages (production)

- `HYPERDRIVE` binding → the PostgreSQL Hyperdrive configuration used by the Pages Function
- `GEMINI_API_KEY` → optional secret; add it under Pages **Settings → Environment variables** as an encrypted/secret variable
- `GEMINI_MODEL` → optional variable; defaults to `gemini-3.6-flash`
- `APP_ORIGIN` → required in production; set it to the exact deployed HTTPS origin, for example `https://your-project.pages.dev`
- `NODE_ENV=production` → set this for the Production environment

Use `npm run build` as the Pages build command and `dist` as the build output directory. The `functions/api/[[path]].ts` file is discovered automatically by Pages and forwards every `/api/*` request to Hono. Add the Hyperdrive binding in the Pages project dashboard (or the Pages Wrangler configuration) and redeploy after changing bindings or variables.

Never place secrets in variables prefixed with `VITE_`, because Vite exposes those values to browser code.

## Commands

| Command | Purpose |
|---|---|
| `npm run cf:dev` | Run the Worker locally with Wrangler (recommended) |
| `npm run dev:node` | Run the Hono app directly in Node.js |
| `npm run dev:frontend` | Run the Vite dev server with HMR (proxy `/api` to Wrangler) |
| `npm run build` | Create the production frontend bundle in `dist/` |
| `npm run cf:deploy` | Deploy to Cloudflare Workers |
| `npm run db:reset` | Rebuild the local SQLite database from the checked official-roster transcription |
| `npm run db:reset:postgres` | Seed an empty PostgreSQL database (refuses to overwrite existing data) |
| `npm run db:verify` | Verify schema, official users, password hashes, roles, and relationships |
| `npm run typecheck` | Run strict TypeScript checks |
| `npm run lint` | Run ESLint, React Hooks, and JSX accessibility rules |
| `npm run test:unit` | Run unit and component tests |
| `npm run test:db` | Seed and verify an isolated database |
| `npm run test:api` | Run isolated authentication and authorization integration tests |
| `npm test` | Run the main automated quality gate |

Test databases are created in temporary directories and do not replace the workspace database.

## Production deployment (Cloudflare Pages)

1. Run `npm ci` and `npm test` locally.
2. In the Pages project, set the build command to `npm run build` and the output directory to `dist`.
3. Create a Hyperdrive instance pointing to your PostgreSQL database:
   ```bash
   npx wrangler hyperdrive create utas-db --connection-string="postgres://user:pass@host:port/db"
   ```
   Note the returned Hyperdrive ID for the Pages binding setup.
4. In Pages **Settings → Bindings**, add the Hyperdrive binding with the name `HYPERDRIVE`.
5. In Pages **Settings → Environment variables**, set `APP_ORIGIN`, `NODE_ENV`, and the optional Gemini variables for both Preview and Production as needed.
6. Redeploy the Pages project.

Pages serves the React assets from `dist/` and the Pages Function serves Hono at `/api/*`. The frontend already calls same-origin relative paths such as `/api/health`, so no `VITE_API_URL` is required.

### Architecture

- **Backend**: Hono on Cloudflare Pages Functions (`functions/api/[[path]].ts` → `server.ts`)
- **Database**: PostgreSQL on Neon (or any provider) via Cloudflare Hyperdrive
- **Frontend**: React 19 + Vite 6 + Tailwind CSS 4, built to `dist/` and served as static assets
- **Sessions**: HTTP-only `Secure` cookies; session data stored in the `sessions` table
- **AI**: Google Gemini with a local fallback engine
- **Cron**: Hourly session purge via `[triggers] crons`

### Data safety

- The existing PostgreSQL schema and data are **never modified or overwritten** by the Worker.
- The database adapter is read/write; the application does not run any DDL on startup.
- Production refuses to start if the schema version is out of date; explicit migrations are required.

## Source-data limitations

The project does not invent academic facts missing or conflicting in the supplied source dataset. Known curriculum gaps and conflicts are recorded in `database/dataset.ts` and reported by the database seeder and verifier.

See `VERIFICATION.md` for the checks run on the delivered archive.

## Render deployment

The repository includes `render.yaml` for a Node.js Web Service. Use PostgreSQL through `DATABASE_URL`; the local SQLite fallback is intended for development only because Render's filesystem is ephemeral unless a persistent disk is attached.

Required Render settings:

- Build command: `npm ci && npm run build`
- Start command: `npm start`
- Health check path: `/api/health`
- `NODE_ENV=production`
- `APP_ORIGIN`: the exact HTTPS service URL, such as `https://your-service.onrender.com`
- `DATABASE_URL`: a PostgreSQL database initialized with the PostgreSQL schema and official seed/verification workflow
- `GEMINI_API_KEY`: optional; the local advisor fallback remains available when it is empty

The server uses Render's `PORT` and listens on `0.0.0.0`.
