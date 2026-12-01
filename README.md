# Denham Electrical – Job Sheets

The Denham Electrical two-page paper job sheet (job sheet + Compulsory Installation Check and Test Sheet), as an iPhone-friendly web app with an office dashboard.

- **Electricians** fill in job sheets on site – labour, materials, all 28 installation checks and test readings, site map, photos, client and Denham signatures – and submit them. Works with poor or no signal.
- **The office** reviews submissions, corrects them (with a full audit trail), prices them with GST, returns or approves them, and keeps a priced PDF that reproduces the paper sheet.

Built with React + Vite and Supabase (Postgres, Auth, Storage, Edge Functions).

| Document | |
|---|---|
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Step-by-step go-live: Supabase, hosting, domain, first admin |
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) | How electricians and the office use it |
| [docs/SECURITY.md](docs/SECURITY.md) | Roles, permissions and how they're enforced |
| [docs/BACKUP_AND_RECOVERY.md](docs/BACKUP_AND_RECOVERY.md) | Backups and restore procedures |
| [docs/TECHNICAL_ASSESSMENT.md](docs/TECHNICAL_ASSESSMENT.md) | Assessment of the prototype, what was built, testing, known limitations |

## Local development

Requires Node.js 22 and Docker.

```bash
npm ci
npm run db:start               # local Supabase with all migrations applied
node scripts/seed-local.mjs    # demo users (see below)
cp .env.example .env.local     # points the app at the local Supabase
npm run dev                    # http://localhost:5173
```

Demo accounts (local only): `office@denham.test` / `Office-pass-123` (administrator), `sam@denham.test` and `alex@denham.test` / `Sparky-pass-123` (electricians). Local emails (invites, password resets) appear at http://127.0.0.1:54324.

Without `.env.local` the app connects to the production Supabase project.

## Tests

```bash
npm run lint
npm test                       # unit tests (pricing, GST, formatting, job model)
npm run test:db                # database security & workflow (needs local Supabase)
npm run build && npx vite preview --host 127.0.0.1 --port 4173 &
E2E_URL=http://127.0.0.1:4173 npm run test:e2e   # browser tests, iPhone + desktop
```

All of these run in GitHub Actions on every pull request.

## Project layout

```
src/            app (see docs/TECHNICAL_ASSESSMENT.md for the full tree)
supabase/       migrations, edge function, database tests, local config
e2e/            end-to-end browser tests
scripts/        local seed data, backup and restore
docs/           documentation
```
