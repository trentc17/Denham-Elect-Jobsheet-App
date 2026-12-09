# Security model

All permissions are enforced **in the database** (Postgres Row Level Security, column privileges and checked functions), not just hidden in the app. Someone calling the API directly with an electrician's login gets exactly the same limits as the app shows.

## Who can do what

| | Electrician | Administrator |
|---|:-:|:-:|
| Create job sheets | ✓ | ✓ |
| Edit their own drafts and returned jobs | ✓ | ✓ (any job) |
| Edit a job after it has been submitted | ✗ | ✓ (every change logged) |
| See other electricians' jobs | ✗ | ✓ |
| Complete checklists, readings, photos, map, signatures | ✓ | ✓ |
| Submit jobs | ✓ (own) | ✓ (own) |
| See hourly rates, material costs, totals | ✗ | ✓ |
| Price, approve, return, complete jobs | ✗ | ✓ |
| Read the audit log | ✗ | ✓ |
| Invite users, change roles, deactivate accounts | ✗ | ✓ |
| Delete jobs | own drafts only | ✓ |

## How it's enforced

- **Row Level Security on every table.** Jobs and every section of a job are visible only to their creator or an administrator. Pricing tables (`job_pricing`, `job_material_prices`, `pricing_settings`) have a single policy: administrators only.
- **Column privileges.** The API cannot write `status`, `job_number`, `created_by`, submission or approval fields directly. Status changes only through `submit_job`, `start_review`, `return_job`, `approve_job` and `complete_job`, each of which checks who is calling and what state the job is in.
- **Locked after submission.** Electricians' edit rights end the moment a job is submitted (and return if an administrator sends it back).
- **Idempotent submission.** Submitting twice (double tap, poor signal retry) never creates a duplicate.
- **Immutable history.** `job_submissions` (what the electrician submitted, per version), `job_reviews` and `audit_log` can't be changed or deleted through the API.
- **Private files.** The `job-files` bucket is private; each file sits under its job's id and the same job rules decide who can read or write it. Only administrators can write approved PDFs. Files are shown through short-lived signed links.
- **Accounts.** Sign-up is invite-only. Deactivating a user removes their access straight away. The last active administrator can't be removed. Users can't change their own role.
- **Keys.** The publishable key in the app is meant to be public; it grants nothing on its own. The secret (service-role) key exists only inside the `admin-users` edge function on Supabase's servers.
- **Price access.** Pricing tables, priced final PDFs, pricing entries in the change log and approval are limited to administrators with *Can see prices* (enforced in the database). Only such an administrator can grant or remove it, and at least one must always remain.
- **Editing after submission.** Electricians can edit only their own job, and only until it's approved; changes after submitting are flagged and logged.
- **Notifications.** Each device's push subscription is visible only to its owner. Only the electrician who submitted a job can trigger its notification, only active administrators receive them, and the signing keys are generated on the server and never leave it (`push_vapid` is server-only).
- **Browser hardening.** Production responses carry a strict Content-Security-Policy, HSTS, `X-Frame-Options: DENY`, `nosniff` and a restrictive Permissions-Policy (`vercel.json` / `netlify.toml`).

## Tests

`supabase/tests/security.test.mjs` (run with `npm run test:db` against a local Supabase) tries, among other things, to:
read data anonymously; read or overwrite another electrician's job and files; read or write any pricing; set `status`, `job_number` or owner directly; self-promote to administrator; approve a job as an electrician; edit or delete a submitted job; submit twice at the same moment; alter a submission snapshot; read the audit log as an electrician; and keep using an account after deactivation. All are refused.
