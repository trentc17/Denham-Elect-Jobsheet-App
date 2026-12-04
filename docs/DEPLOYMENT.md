# Going live – deployment guide

This takes the app from the GitHub repository to a secure, production web address that electricians open on their iPhones. Allow about an hour. Steps marked **(dashboard)** are done in a web browser; steps marked **(terminal)** need a computer with [Node.js 22](https://nodejs.org) installed.

You will need:

- The existing Supabase project (`kbpoxtqgpxhupmgcqesa`) and its database password
- A hosting account – these steps use **Vercel** (free tier is fine); Netlify works too
- Access to the DNS settings for your domain (e.g. `denhamelectrical.com.au`)

---

## 1. Supabase plan (dashboard)

The **Free plan is fine for a small team** (it was chosen for the current team of two electricians and one administrator). The app includes what's needed to run well on it:

| Free plan limit | How the app handles it |
|---|---|
| Project pauses after about a week with no activity | `.github/workflows/keep-alive.yml` pings the database every Monday and Thursday, so it never goes quiet for a week – e.g. over a Christmas shutdown. It works without any setup. If a ping ever fails, GitHub emails the repository owner: open the Supabase dashboard and click **Restore project** (no data is lost). GitHub switches off scheduled workflows in repositories with no commits for 60 days and emails you when it does – re-enable it under *Actions → Keep Supabase awake*. |
| 1 GB of file storage (photos, signatures, maps, PDFs) | Roughly 2–4 MB per job. *Settings → Cloud storage* shows how much is used. Once a job's approved PDF is saved on the office computer, open the job and use **Free up space** to remove its photos and PDFs from the cloud (details, checks, signatures, map and history are kept). |
| No backups you can restore yourself | Save each approved PDF on the office computer and back that folder up as usual. To protect everything else too (drafts, history, users), switch on the free nightly backup – [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md). |
| Built-in email sends only a few messages an hour | Plenty for occasional invitations and password resets. Custom SMTP (step 4) is optional. |

Move to **Pro** (about US$25/month: daily backups, 100 GB storage, never pauses) if the team grows, storage keeps filling up, or you want backups managed for you. Check current limits at [supabase.com/pricing](https://supabase.com/pricing).

## 2. Back up what is there now (dashboard)

Before changing anything: *Database → Backups* (Pro) or run `./scripts/backup.sh` (see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)).

## 3. Create the database tables and security rules

The database changes are in `supabase/migrations/` (thirteen files, run in name order). They are safe to run on the current project: the prototype's `jobs` table is kept, renamed to `jobs_legacy`, and can be imported later from the app.

**Option A – terminal (recommended)**

```bash
npm ci
npx supabase login
npx supabase link --project-ref kbpoxtqgpxhupmgcqesa
npx supabase db push
```

**Option B – dashboard:** *SQL Editor → New query*, paste the full contents of each file in `supabase/migrations/` **in order**, and run each one.

Check: *Table Editor* now shows `profiles`, `jobs`, `job_labour`, `job_materials`, `job_check_results`, `job_signatures`, `job_attachments`, `job_pricing`, `job_material_prices`, `pricing_settings`, `app_settings`, `job_submissions`, `job_reviews`, `audit_log`, each marked **RLS enabled**. *Storage* shows a private bucket called `job-files`.

## 4. Authentication settings (dashboard)

*Authentication → Sign In / Providers*
- **Allow new users to sign up: OFF** (accounts are created by invitation only)
- Email provider: enabled, **Confirm email: ON**
- Minimum password length: 8 or more. On Pro, also turn on *leaked password protection*.

*Authentication → URL Configuration* (after step 7 you'll know the final address)
- **Site URL:** `https://jobs.denhamelectrical.com.au`
- **Redirect URLs:** `https://jobs.denhamelectrical.com.au/**`

*Authentication → Emails → SMTP Settings* (optional on a small team, recommended later) – connect your own email service (e.g. Google Workspace, Microsoft 365, Resend or Postmark) so invitations and password-reset emails are delivered reliably and come from your domain. Optionally edit the *Invite user* and *Reset password* templates to mention Denham Electrical.

## 5. Deploy the user-invite function (terminal)

Inviting users needs the Supabase secret key, so it runs on Supabase's servers, never in the browser:

```bash
npx supabase functions deploy admin-users --project-ref kbpoxtqgpxhupmgcqesa --no-verify-jwt
```

**Or from GitHub (no terminal needed):** create a Supabase personal access token (*supabase.com → Account → Access Tokens*), add it to the repository as the Actions secret `SUPABASE_ACCESS_TOKEN`, then *Actions → Deploy invite function → Run workflow*.

**Or from the dashboard (no terminal needed):** *Edge Functions → Deploy a new function → Via Editor*, name it exactly `admin-users` (set the name *before* deploying – the editor picks a random name otherwise, and it can't be renamed), paste the contents of `supabase/functions/admin-users/index.ts`, and deploy. Then open the function's *Details* and turn **off** *Verify JWT with legacy secret* — the function checks for a signed-in administrator itself, and the gateway check rejects sign-ins on projects using the newer JWT signing keys.

The secret key is supplied to the function automatically – you don't need to copy it anywhere.

## 6. Create the first administrator (dashboard)

1. *Authentication → Users → Add user → Send invitation* to your own email (or *Create new user* with a password).
2. Accept the invitation and set your password once the app is live (or now, at the URL in the email).
3. *SQL Editor*, replacing the email and name:

```sql
update public.profiles
set role = 'admin', full_name = 'Your Name'
where email = 'you@denhamelectrical.com.au';
```

From now on, invite everyone else from inside the app (*Users → Invite user*).

## 7. Host the app on Vercel (dashboard)

1. [vercel.com](https://vercel.com) → *Add New → Project* → import `trentc17/Denham-Elect-Jobsheet-App` (GitHub).
2. Framework preset: **Vite** (detected automatically). Leave build settings as they are – `vercel.json` sets them.
3. *Environment Variables*:
   - `VITE_SUPABASE_URL` = `https://kbpoxtqgpxhupmgcqesa.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = your **publishable** key (*Supabase → Project Settings → API Keys*). Never use the secret/service key here.
4. *Deploy*. Every push to `main` deploys automatically; pull requests get preview links.

`vercel.json` provides page routing, long-term caching of app files and security headers (Content-Security-Policy, HSTS, no framing). **Netlify** alternative: import the repo – `netlify.toml` contains the same settings – and add the same two environment variables.

## 8. Your own secure domain (dashboard)

1. Vercel → project → *Settings → Domains* → add `jobs.denhamelectrical.com.au`.
2. At your domain registrar add the DNS record Vercel shows (usually a `CNAME` to `cname.vercel-dns.com`).
3. HTTPS certificates are issued and renewed automatically.
4. Go back to step 4 and set the Site URL and Redirect URLs to this address.

## 9. Set up the app (in the app, as administrator)

- *Settings → Hourly rates*: tradesman, senior apprentice and junior apprentice hourly rates and GST (used automatically on every job). Disposal or recycling is charged as a material line on each job, not a set fee.
- *Users*: give each person a job role so their labour hours land on the right line.
- *Settings → Company details*: confirm company name and licence number, add your **ABN**, and paste your **Terms and Conditions of Trade** (shown to clients before signing and printed on the PDF).
- *Settings → Earlier version → Import earlier jobs* to bring across jobs saved in the prototype.
- *Users → Invite user* for each electrician.

## 10. Put it on the electricians' phones

On each iPhone: open the address in **Safari** → *Share* → **Add to Home Screen**. It then opens full-screen like an app, with the DE icon, and works with poor or no signal (changes sync automatically when signal returns).

## 11. Go-live checklist

- [ ] An electrician signs in on a real iPhone, completes a job sheet with photos, a site map and both signatures, and submits it
- [ ] Turn on Aeroplane mode mid-job, keep editing, close the app, reopen, turn signal back on – nothing is lost
- [ ] The electrician cannot see rates, prices or the admin area
- [ ] Administrator sees the job under *New submissions*, prices it, returns it with a comment; electrician corrects and resubmits
- [ ] Administrator approves – the priced PDF looks right, downloads on iPhone and desktop, and is listed under *Documents*
- [ ] Password reset email arrives and works
- [ ] *Actions → Keep Supabase awake → Run workflow* succeeds (green tick)
- [ ] A folder on the office computer is set up for approved PDFs, and it is backed up
- [ ] Optional: nightly backup secrets added ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md))

## Updating the app later

Database changes go in a new file in `supabase/migrations/` and are applied with `npx supabase db push`. App changes deploy automatically when merged to `main`. GitHub Actions (`.github/workflows/ci.yml`) runs lint, unit tests, database security tests and the full end-to-end workflow on every pull request.
