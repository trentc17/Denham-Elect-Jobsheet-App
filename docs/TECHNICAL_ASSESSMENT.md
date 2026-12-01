# Technical assessment and development record

## 1. Assessment of the prototype (as uploaded)

**Architecture:** React 19 + Vite single-page app; one 1,100-line `App.jsx` holding all state, the three steps, a hand-built print-to-PDF HTML template and the site-map canvas; Supabase used for email/password sign-in and a single `jobs` table storing the whole job as JSON (`job_data`).

**Working:** sign-in; three-step navigation; every paper field enterable; all 28 checklist items with OK/N/A and readings; finger-drawn map; local draft saving; 1.5-second autosave of one draft to Supabase; "My Jobs" list; browser print-to-PDF.

**Defects found**
- The repository did not build: files had been flattened out of `src/`/`public/` and a stray `;` in `App.css` broke the production CSS build. No `.gitignore`.
- PDF labour table printed the Denham signature date inside a `<p>` in each row, so the Date column was empty and columns shifted.
- Autosave could create duplicate jobs when typing during the first save.
- Every job stayed a draft; "Finish review" only showed an alert; there was no way to start a second job.
- No sign-out button (the function existed but wasn't wired); photo upload written but not connected.
- Map stored as a base64 image inside the job JSON.
- Hourly rates and totals editable by electricians.
- Signatures were text boxes.
- Checklist readings tied to array positions (fragile).
- No database migrations, roles or Row Level Security in the repository – security of the `jobs` table unknown.
- 5 ESLint errors; Vite starter CSS overriding app styles (header title invisible).

## 2. What was built

| Stage | Delivered |
|---|---|
| 0 Repair | Restored `src/`/`public/` layout, CSS fix, `.gitignore`, ESLint clean |
| 1 Restructure & bugs | Modular source tree, router, multiple jobs, sign-out, fixed PDF, duplicate-proof saving (client-generated ids + upserts), stable checklist ids |
| 2 Backend | Migrations for roles/profiles, normalised job tables, admin-only pricing, submissions snapshots, reviews, audit log, private storage; RLS + column privileges; workflow functions; legacy importer; invite-user edge function |
| 3 Electrician workflow | Paper-faithful three steps, auto total hours, OK/N/A toggles, readings, map drawing (incl. over a photo), photo upload with compression, signature pads, validation, declaration, idempotent submission, offline-first autosave, installable on iPhone, works with no signal |
| 4 Administrator | Dashboard by status with search/filters, review with corrections (audited), pricing with live GST totals, return/approve/complete, history (timeline, versions, change log), users, settings |
| 5 PDF | Vector two-page reproduction of the paper sheet (+ photo pages, + terms page if set) generated on the phone or desktop; correct AUD formatting; signatures, map and photos embedded; submitted and approved versions stored separately in the cloud |
| 6 Production readiness | Unit, database-security and end-to-end tests; CI; offline service worker; security headers; Vercel/Netlify config; backups; documentation |

## 3. Source structure

```
src/
  App.jsx               routes + sign-in gate
  brand.js              logo and colours
  styles.css            design system (black / gold / silver, mobile-first)
  lib/                  supabase client, money/GST, dates, job model, images, storage, offline store
  data/                 checklist (28 items, stable ids), declaration wording
  api/                  jobs, admin, error messages
  auth/                 session/profile provider, sign-in, set password
  components/           UI kit, layout, signature pad, map drawing, photos, private images
  features/job/         three-step job sheet, autosave hook, read-only sheet view, history
  features/home/        electrician's job list
  features/admin/       dashboard, job review, pricing, history, users, settings
  features/pdf/         PDF document and generator
supabase/
  migrations/           schema, security, functions/storage
  functions/admin-users invite users (service key stays server-side)
  tests/                database security & workflow tests
e2e/                    browser tests: full workflow; offline/interrupted session
scripts/                local seed data, backup/restore
docs/                   deployment, security, backups, user guide
```

## 4. Testing performed (local Supabase in Docker, Chromium)

- **Unit (Vitest, 12 tests):** GST and totals in whole cents, AUD formatting, hours calculation, job model, checklist integrity.
- **Database (11 tests):** cross-user isolation, pricing invisible to electricians via direct API calls, workflow-column protection, self-promotion, storage isolation, declaration requirement, concurrent double submission → exactly one, edit lock after submission, immutable snapshots, admin corrections recorded in the audit log, return/resubmit/approve/complete, deactivation, last-admin protection.
- **End-to-end (6 tests):** electrician on an emulated iPhone 14 completes every section (28 checks, readings, map, photo, two signatures) and submits; admin reviews, corrects, prices ($925.00 + $92.50 GST = $1,017.50), returns; electrician edits **offline**, reconnects, resubmits (version 2); admin approves – the stored PDF is checked for content, totals and page count; completes; dashboard search. Separately: offline edit → app closed → app reopened with **no network** (service worker) → edit present → syncs on reconnect. Both run against the production build with the production security headers; no browser errors.
- Migration rehearsal over a copy of the prototype schema (`jobs` → `jobs_legacy`) and legacy import.
- Invite function: electrician refused, admin invite delivered, duplicate rejected.

## 5. Known limitations and recommendations

- **Real-device testing still needed.** Tests ran in Chromium with iPhone emulation; please complete the go-live checklist in [DEPLOYMENT.md](DEPLOYMENT.md) on actual iPhones (Safari) before relying on it.
- **Content to supply:** Terms and Conditions of Trade text and ABN (*Settings*); an official logo file would replace the redrawn monogram (`src/brand.js`, `public/` icons).
- **Material costs** are treated as GST-inclusive with ex-GST derived (overridable), matching the "$ COST / $ COST EXC. GST" columns.
- **Same job edited on two devices at once:** the last save wins.
- **Lists refresh** when the app is opened or regains focus (not live push).
- **Removed photos / redrawn maps** on a draft leave the superseded file in storage (small; *Free up space* and deleting a draft both clean up).
- **Supabase Free plan** (chosen for the current three-person team): keep-alive workflow prevents pausing; *Free up space* and the storage meter manage the 1 GB file allowance; approved PDFs are kept on the office computer, with the optional nightly backup for everything else.
- **Email delivery:** configure custom SMTP before inviting staff.
