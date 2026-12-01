-- Denham Electrical job sheet — core schema
-- Roles, jobs and every section of the two-page paper job sheet.
--
-- Safe to run on the existing project: a pre-existing prototype `jobs`
-- table (with a `job_data` jsonb column) is renamed to `jobs_legacy`
-- and can be imported afterwards with public.import_legacy_jobs().

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Preserve anything already in the project
-- Any existing table or type with a name this migration needs (for example
-- the prototype's `jobs` table, or a `job_pricing` table created earlier) is
-- kept, renamed with a `_legacy` suffix, rather than overwritten. Legacy
-- tables become read-only and administrator-only (see the security
-- migration). The prototype's jobs can be imported afterwards with
-- public.import_legacy_jobs().
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  ty text;
  c text;
begin
  foreach t in array array['profiles', 'jobs', 'job_labour', 'job_materials', 'job_check_results',
                           'job_attachments', 'job_signatures', 'pricing_settings', 'app_settings',
                           'job_pricing', 'job_material_prices', 'job_submissions', 'job_reviews',
                           'audit_log']
  loop
    if to_regclass('public.' || t) is not null then
      if to_regclass('public.' || t || '_legacy') is not null then
        raise exception 'Both public.% and public.%_legacy already exist – please contact the developer', t, t;
      end if;
      execute format('alter table public.%I rename to %I', t, t || '_legacy');
      execute format('alter table public.%I enable row level security', t || '_legacy');
      -- Rename its constraints and indexes too (e.g. jobs_pkey, jobs_created_by_fkey)
      -- so the new tables get the standard names the app relies on.
      for c in select conname from pg_constraint
               where conrelid = ('public.' || t || '_legacy')::regclass and conname like t || '\_%' escape '\'
      loop
        execute format('alter table public.%I rename constraint %I to %I',
                       t || '_legacy', c, t || '_legacy' || substr(c, length(t) + 1));
      end loop;
      for c in select indexname from pg_indexes
               where schemaname = 'public' and tablename = t || '_legacy' and indexname like t || '\_%' escape '\'
                 and indexname not like t || '\_legacy%' escape '\'
      loop
        execute format('alter index public.%I rename to %I', c, t || '_legacy' || substr(c, length(t) + 1));
      end loop;
      raise notice 'Existing table public.% kept as public.%_legacy', t, t;
    end if;
  end loop;

  foreach ty in array array['app_role', 'job_status', 'check_result', 'attachment_kind']
  loop
    if exists (select 1 from pg_type where typname = ty and typnamespace = 'public'::regnamespace) then
      execute format('alter type public.%I rename to %I', ty, ty || '_legacy');
      raise notice 'Existing type public.% kept as public.%_legacy', ty, ty;
    end if;
  end loop;

  if to_regclass('public.job_number_seq') is not null then
    alter sequence public.job_number_seq rename to job_number_seq_legacy;
  end if;
end $$;

-- An earlier sign-up trigger with the same name is replaced by the one below.
drop trigger if exists on_auth_user_created on auth.users;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('electrician', 'admin');

create type public.job_status as enum (
  'draft',        -- electrician is still filling it in
  'submitted',    -- electrician submitted; new in the admin dashboard
  'in_review',    -- an administrator has opened it for review
  'returned',     -- sent back to the electrician for correction
  'approved',     -- priced and approved by an administrator
  'completed'     -- closed off / invoiced
);

create type public.check_result as enum ('OK', 'N/A');

create type public.attachment_kind as enum (
  'photo', 'map', 'pdf_submitted', 'pdf_approved'
);

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text not null default '',
  role        public.app_role not null default 'electrician',
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- New auth users automatically get an electrician profile.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when new.raw_app_meta_data ->> 'role' = 'admin'
         then 'admin'::public.app_role else 'electrician'::public.app_role end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for users that existed before this migration.
insert into public.profiles (id, email)
select id, coalesce(email, '') from auth.users
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Role helpers (security definer so they can be used inside RLS policies
-- without recursive policy evaluation)
-- ---------------------------------------------------------------------------
create or replace function public.is_active_user()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.active
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------
create sequence public.job_number_seq start 1001;

create table public.jobs (
  id                  uuid primary key default gen_random_uuid(),
  job_number          text not null unique
                        default ('DE-' || lpad(nextval('public.job_number_seq')::text, 5, '0')),
  status              public.job_status not null default 'draft',
  created_by          uuid not null default auth.uid() references public.profiles (id),

  -- Page 1 header
  meter_number        text not null default '',
  tradesperson        text not null default '',
  client_order        text not null default '',
  safety_certificate  text not null default '',
  address             text not null default '',
  job_date            date,
  description         text not null default '',
  email               text not null default '',

  -- Hours against each labour line (rates are admin-only, see job_pricing)
  tradesman_hours            numeric(7,2),
  senior_apprentice_hours    numeric(7,2),
  apprentice_hours           numeric(7,2),

  -- Page 2 readings & notes
  earth_resistance    text not null default '',
  earth_fault_loop    text not null default '',
  rcd_trip_time       text not null default '',
  men_an              text not null default '',
  men_ae              text not null default '',
  men_ne              text not null default '',
  comments            text not null default '',
  map_notes           text not null default '',

  declaration_confirmed boolean not null default false,

  -- Workflow
  submission_version  integer not null default 0,
  submitted_at        timestamptz,
  submitted_by        uuid references public.profiles (id),
  reviewed_by         uuid references public.profiles (id),
  approved_at         timestamptz,
  approved_by         uuid references public.profiles (id),
  completed_at        timestamptz,
  return_comments     text not null default '',

  legacy_id           uuid unique,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  updated_by          uuid default auth.uid() references public.profiles (id)
);

create index jobs_created_by_idx on public.jobs (created_by);
create index jobs_status_idx on public.jobs (status);
create index jobs_submitted_at_idx on public.jobs (submitted_at desc);

-- Labour table (DATE / NAME / START / FINISH / TRAVEL / TOTAL HRS)
create table public.job_labour (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references public.jobs (id) on delete cascade,
  position     integer not null default 0,
  work_date    date,
  name         text not null default '',
  start_time   text not null default '',
  finish_time  text not null default '',
  travel       text not null default '',
  total_hours  text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index job_labour_job_idx on public.job_labour (job_id);

-- Materials used (QTY / MATERIALS USED / SUPPLIER). Costs are admin-only.
create table public.job_materials (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references public.jobs (id) on delete cascade,
  position     integer not null default 0,
  quantity     text not null default '',
  description  text not null default '',
  supplier     text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index job_materials_job_idx on public.job_materials (job_id);

-- Compulsory installation check results (OK / N/A per checklist item)
create table public.job_check_results (
  job_id      uuid not null references public.jobs (id) on delete cascade,
  item_id     text not null,
  result      public.check_result not null,
  updated_at  timestamptz not null default now(),
  primary key (job_id, item_id)
);

-- Files: photos, site map drawing and generated PDFs (signatures live in job_signatures)
create table public.job_attachments (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.jobs (id) on delete cascade,
  kind          public.attachment_kind not null,
  storage_path  text not null,
  caption       text not null default '',
  version       integer,
  position      integer not null default 0,
  created_by    uuid default auth.uid() references public.profiles (id),
  created_at    timestamptz not null default now()
);
create index job_attachments_job_idx on public.job_attachments (job_id);
create unique index job_attachments_one_map on public.job_attachments (job_id) where kind = 'map';

-- Sign-off blocks (DENHAM TO SIGN / CLIENT TO SIGN)
create table public.job_signatures (
  job_id         uuid not null references public.jobs (id) on delete cascade,
  party          text not null check (party in ('denham', 'client')),
  name_position  text not null default '',
  signed_date    date,
  storage_path   text,
  updated_at     timestamptz not null default now(),
  primary key (job_id, party)
);

-- ---------------------------------------------------------------------------
-- Pricing (administrators only)
-- ---------------------------------------------------------------------------
create table public.pricing_settings (
  id                        boolean primary key default true check (id),
  tradesman_rate            numeric(10,2) not null default 0,
  senior_apprentice_rate    numeric(10,2) not null default 0,
  apprentice_rate           numeric(10,2) not null default 0,
  disposal_fee              numeric(10,2) not null default 0,
  gst_rate                  numeric(5,4) not null default 0.10,
  updated_at                timestamptz not null default now(),
  updated_by                uuid default auth.uid() references public.profiles (id)
);
insert into public.pricing_settings (id) values (true);

-- Company details shown on the job sheet (readable by every signed-in user).
create table public.app_settings (
  id                boolean primary key default true check (id),
  company_name      text not null default 'Denham Electrical Pty Ltd',
  licence_number    text not null default 'EC15143',
  abn               text not null default '',
  terms_text        text not null default '',
  updated_at        timestamptz not null default now(),
  updated_by        uuid default auth.uid() references public.profiles (id)
);
insert into public.app_settings (id) values (true);

create table public.job_pricing (
  job_id                    uuid primary key references public.jobs (id) on delete cascade,
  tradesman_rate            numeric(10,2),
  senior_apprentice_rate    numeric(10,2),
  apprentice_rate           numeric(10,2),
  disposal_fee              numeric(10,2),
  gst_rate                  numeric(5,4) not null default 0.10,
  total_ex_gst              numeric(12,2),
  gst                       numeric(12,2),
  total_inc_gst             numeric(12,2),
  notes                     text not null default '',
  updated_at                timestamptz not null default now(),
  updated_by                uuid default auth.uid() references public.profiles (id)
);

create table public.job_material_prices (
  material_id   uuid primary key references public.job_materials (id) on delete cascade,
  job_id        uuid not null references public.jobs (id) on delete cascade,
  cost          numeric(12,2),
  cost_ex_gst   numeric(12,2),
  updated_at    timestamptz not null default now()
);
create index job_material_prices_job_idx on public.job_material_prices (job_id);

-- ---------------------------------------------------------------------------
-- Workflow history
-- ---------------------------------------------------------------------------
-- Immutable snapshot of exactly what the electrician submitted, per version.
create table public.job_submissions (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.jobs (id) on delete cascade,
  version       integer not null,
  submitted_by  uuid not null references public.profiles (id),
  submitted_at  timestamptz not null default now(),
  snapshot      jsonb not null,
  unique (job_id, version)
);

-- Approvals, returns and other review events.
create table public.job_reviews (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references public.jobs (id) on delete cascade,
  action      text not null check (action in
                ('submitted', 'review_started', 'returned', 'approved', 'completed', 'reopened')),
  comments    text not null default '',
  actor       uuid not null references public.profiles (id),
  created_at  timestamptz not null default now()
);
create index job_reviews_job_idx on public.job_reviews (job_id, created_at);

-- Field-level change history for submitted jobs and all pricing.
create table public.audit_log (
  id          bigint generated always as identity primary key,
  job_id      uuid,
  table_name  text not null,
  row_key     text not null,
  action      text not null,
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
create index audit_log_job_idx on public.audit_log (job_id, changed_at);
