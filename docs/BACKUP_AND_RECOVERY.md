# Backups and recovery

## What needs protecting

| Data | Where it lives |
|---|---|
| Job sheets, labour, materials, checks, readings, pricing, users, history | Supabase Postgres database |
| Photos, site maps, signatures, submitted and approved PDFs | Supabase Storage, private bucket `job-files` |
| Unsynced work on a phone | That phone's browser storage until it syncs |
| The app itself | GitHub repository (and every Vercel deployment) |

## Backup layers

1. **Approved PDFs on the office computer (all plans)** – the finished, priced job sheet for every job. Keep that folder backed up (cloud drive or external disk). On the Free plan this is your main record; use *Free up space* only after the PDF is saved.
1. **Supabase automatic backups (Pro plan only)** – daily, kept for 7 days. Optional *Point-in-Time Recovery* add-on restores to any second. Supabase dashboard → *Database → Backups*. **The Free plan has no backups you can restore** – use the nightly backup below if you want drafts, history and users protected too.
2. **Off-site nightly backup (included, optional, works on the Free plan)** – `.github/workflows/backup.yml` dumps the database and downloads every stored file each night, kept for 30 days as a private GitHub artifact. To switch it on, add these *repository secrets* (GitHub → Settings → Secrets and variables → Actions):
   - `SUPABASE_DB_URL` – *Supabase → Connect → Session pooler* connection string, with your database password
   - `SUPABASE_URL` – `https://kbpoxtqgpxhupmgcqesa.supabase.co`
   - `SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)` – *Project Settings → API Keys → secret key*

   Backups contain customers' personal information. Keep the repository private.
3. **Manual backup** – any time, from a computer:
   ```bash
   SUPABASE_DB_URL='…' SUPABASE_URL='…' SUPABASE_SERVICE_ROLE_KEY='…' ./scripts/backup.sh backups
   ```
   Creates `backups/<timestamp>/` with `roles.sql`, `schema.sql`, `data.sql` and `storage/`.
4. **Built-in history** – every submission is stored unchanged (`job_submissions`), every change after submission and all pricing changes are in the change log (`audit_log`), and approvals/returns are in `job_reviews`.

## Recovery procedures

### A job was changed by mistake
Admin → open the job → *History*. The change log shows every field before and after, who changed it and when; *View as submitted* shows each original submission. Re-enter the correct values on the *Correct* tab (this is itself logged).

### A job or file was deleted
Electricians can only delete their own unsubmitted drafts. For anything else, restore the backup into a **new** temporary Supabase project (below), then copy the needed rows across with the SQL editor, and the files with `node scripts/backup-storage.mjs`.

### A job's photos were removed with *Free up space*
They can't be brought back from Supabase. Use the approved PDF saved on the office computer (it contains the photos), or the nightly backup's `storage/` folder from before that date.

### The project was paused (Free plan)
Supabase dashboard → the project → **Restore project**. Takes a few minutes; nothing is lost. The keep-alive workflow normally prevents this – check it's still enabled under *Actions*.

### The whole database needs to go back in time (Pro)
Supabase dashboard → *Database → Backups* → choose a daily backup (or a point in time with PITR) → *Restore*. The project is unavailable for a few minutes. Anything entered after that point is lost, except unsynced work still on phones, which syncs again afterwards.

### Restore from your own backup into a new project
1. Create a new Supabase project.
2. Restore the database (*Connect* → session pooler connection string of the **new** project):
   ```bash
   psql "$NEW_DB_URL" -f backups/<ts>/roles.sql
   psql "$NEW_DB_URL" -f backups/<ts>/schema.sql
   psql "$NEW_DB_URL" -c "SET session_replication_role = replica" -f backups/<ts>/data.sql
   ```
3. Restore the files:
   ```bash
   SUPABASE_URL=https://<new-ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<new secret key> \
     node scripts/backup-storage.mjs backups/<ts>/storage --restore
   ```
4. Deploy the edge function to the new project (`npx supabase functions deploy admin-users --project-ref <new-ref>`) and repeat the authentication settings in [DEPLOYMENT.md](DEPLOYMENT.md) step 4.
5. In Vercel, change `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the new project and redeploy.

### A bad app release
Vercel → project → *Deployments* → pick the last good deployment → *Promote to Production* (instant). Then fix and redeploy.

### A phone with unsynced work is lost or broken
Work that had synced is safe in Supabase. Work done with no signal and never synced exists only on that phone – ask electricians to open the app with signal before leaving site (the job page shows *All changes saved* when synced).

## Test your backups

Every three months, restore the latest backup into a temporary project and open a few jobs and PDFs. A backup that has never been restored isn't proven to work.
