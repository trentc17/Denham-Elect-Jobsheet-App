-- Denham Electrical job sheet — triggers, privileges and Row Level Security

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
create or replace function public.can_view_job(p_job_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or exists (
    select 1 from public.jobs j
    where j.id = p_job_id and j.created_by = auth.uid() and public.is_active_user()
  );
$$;

-- Electricians may edit their own job only while it is a draft or has been
-- returned to them. Administrators may correct any job.
create or replace function public.can_edit_job(p_job_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or exists (
    select 1 from public.jobs j
    where j.id = p_job_id
      and j.created_by = auth.uid()
      and j.status in ('draft', 'returned')
      and public.is_active_user()
  );
$$;

-- ---------------------------------------------------------------------------
-- Timestamps
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.touch_job()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

create trigger jobs_touch before update on public.jobs
  for each row execute function public.touch_job();

do $$
declare t text;
begin
  foreach t in array array['profiles','job_labour','job_materials','job_check_results',
                           'job_signatures','pricing_settings','app_settings','job_pricing',
                           'job_material_prices']
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.touch_updated_at()',
      t || '_touch', t);
  end loop;
end $$;

-- Bump the parent job's updated_at when any section changes, so every device
-- can tell which copy is newest.
create or replace function public.bump_parent_job()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_job uuid := coalesce(new.job_id, old.job_id);
begin
  update public.jobs set updated_at = now() where id = v_job and updated_at < now();
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['job_labour','job_materials','job_check_results','job_signatures','job_attachments']
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.bump_parent_job()',
      t || '_bump_job', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Audit trail
-- Draft edits are not logged (they are the electrician's working copy).
-- Everything after submission — including every administrator correction —
-- and all pricing changes are recorded with before/after values.
-- ---------------------------------------------------------------------------
create or replace function public.audit_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_job uuid;
  v_key text;
  v_status public.job_status;
begin
  if tg_table_name = 'jobs' then
    v_job := coalesce(new.id, old.id);
    v_key := v_job::text;
  elsif tg_table_name in ('pricing_settings', 'app_settings') then
    v_job := null;
    v_key := tg_table_name;
  else
    v_job := coalesce((v_new ->> 'job_id')::uuid, (v_old ->> 'job_id')::uuid);
    v_key := coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'material_id', v_old ->> 'material_id',
                      coalesce(v_new, v_old) ->> 'item_id', coalesce(v_new, v_old) ->> 'party', v_job::text);
  end if;

  -- Ignore no-op updates (only timestamps changed).
  if tg_op = 'UPDATE' and
     (v_old - 'updated_at' - 'updated_by') = (v_new - 'updated_at' - 'updated_by') then
    return null;
  end if;

  if v_job is not null and tg_table_name not in ('job_pricing', 'job_material_prices') then
    select status into v_status from public.jobs where id = v_job;
    if tg_table_name = 'jobs' then
      v_status := coalesce(old.status, new.status);
    end if;
    if v_status is null or v_status = 'draft' then
      return null;
    end if;
  end if;

  insert into public.audit_log (job_id, table_name, row_key, action, old_data, new_data, changed_by)
  values (v_job, tg_table_name, v_key, lower(tg_op), v_old, v_new, auth.uid());
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['jobs','job_labour','job_materials','job_check_results','job_signatures',
                           'job_attachments','job_pricing','job_material_prices','pricing_settings',
                           'app_settings']
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_change()',
      t || '_audit', t);
  end loop;
end $$;

-- Electricians may change their own name but never their role or active flag.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- auth.uid() is null for trusted server-side callers (SQL editor, service key).
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.email is distinct from old.email then
      raise exception 'Only administrators can change roles or account status'
        using errcode = '42501';
    end if;
  end if;
  -- Never allow the last active administrator to be removed.
  if old.role = 'admin' and old.active and (new.role <> 'admin' or not new.active) then
    if (select count(*) from public.profiles where role = 'admin' and active and id <> old.id) = 0 then
      raise exception 'At least one active administrator is required' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- ---------------------------------------------------------------------------
-- Table privileges
-- Nothing is reachable anonymously. Workflow columns (status, submission and
-- approval fields, job number, owner) cannot be written directly through the
-- API; they change only through the workflow functions below.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, public;

grant usage on schema public to authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, role, active) on public.profiles to authenticated;

grant select, delete on public.jobs to authenticated;
grant insert (
  id, meter_number, tradesperson, client_order, safety_certificate, address, job_date,
  description, email, tradesman_hours, senior_apprentice_hours, apprentice_hours,
  earth_resistance, earth_fault_loop, rcd_trip_time, men_an, men_ae, men_ne,
  comments, map_notes, declaration_confirmed
) on public.jobs to authenticated;
grant update (
  meter_number, tradesperson, client_order, safety_certificate, address, job_date,
  description, email, tradesman_hours, senior_apprentice_hours, apprentice_hours,
  earth_resistance, earth_fault_loop, rcd_trip_time, men_an, men_ae, men_ne,
  comments, map_notes, declaration_confirmed
) on public.jobs to authenticated;
grant usage on sequence public.job_number_seq to authenticated;

grant select, insert, update, delete on
  public.job_labour, public.job_materials, public.job_check_results,
  public.job_signatures, public.job_attachments
to authenticated;

grant select, insert, update, delete on public.job_pricing, public.job_material_prices to authenticated;
grant select, update on public.pricing_settings, public.app_settings to authenticated;
grant select on public.job_submissions, public.job_reviews, public.audit_log to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles             enable row level security;
alter table public.jobs                 enable row level security;
alter table public.job_labour           enable row level security;
alter table public.job_materials        enable row level security;
alter table public.job_check_results    enable row level security;
alter table public.job_signatures       enable row level security;
alter table public.job_attachments      enable row level security;
alter table public.pricing_settings     enable row level security;
alter table public.app_settings         enable row level security;
alter table public.job_pricing          enable row level security;
alter table public.job_material_prices  enable row level security;
alter table public.job_submissions      enable row level security;
alter table public.job_reviews          enable row level security;
alter table public.audit_log            enable row level security;

-- Profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Jobs
-- (Policies on jobs test the row's own columns rather than looking the row up,
-- so they also work for a row being inserted in the same statement.)
create policy jobs_select on public.jobs for select to authenticated
  using (public.is_admin() or (created_by = auth.uid() and public.is_active_user()));
create policy jobs_insert on public.jobs for insert to authenticated
  with check (created_by = auth.uid() and status = 'draft' and public.is_active_user());
create policy jobs_update on public.jobs for update to authenticated
  using (public.is_admin() or
         (created_by = auth.uid() and status in ('draft', 'returned') and public.is_active_user()))
  with check (public.is_admin() or
         (created_by = auth.uid() and status in ('draft', 'returned') and public.is_active_user()));
create policy jobs_delete on public.jobs for delete to authenticated
  using (public.is_admin() or (created_by = auth.uid() and status = 'draft'));

-- Job sections
do $$
declare t text;
begin
  foreach t in array array['job_labour','job_materials','job_check_results','job_signatures']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (public.can_view_job(job_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_edit_job(job_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.can_edit_job(job_id))', t || '_delete', t);
  end loop;
end $$;

-- Attachments: approved PDFs are administrator-only; submitted PDFs are
-- recorded by submit_job() and cannot be removed by the electrician.
create policy job_attachments_select on public.job_attachments for select to authenticated
  using (public.can_view_job(job_id));
create policy job_attachments_insert on public.job_attachments for insert to authenticated
  with check (public.can_edit_job(job_id) and (kind in ('photo', 'map') or public.is_admin()));
create policy job_attachments_update on public.job_attachments for update to authenticated
  using (public.can_edit_job(job_id) and (kind in ('photo', 'map') or public.is_admin()))
  with check (public.can_edit_job(job_id) and (kind in ('photo', 'map') or public.is_admin()));
create policy job_attachments_delete on public.job_attachments for delete to authenticated
  using (public.can_edit_job(job_id) and (kind in ('photo', 'map') or public.is_admin()));

-- Pricing: administrators only, for every operation.
create policy pricing_settings_admin on public.pricing_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy job_pricing_admin on public.job_pricing for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy job_material_prices_admin on public.job_material_prices for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Company details: everyone signed in can read; administrators edit.
create policy app_settings_select on public.app_settings for select to authenticated
  using (public.is_active_user());
create policy app_settings_update on public.app_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- History: read-only through the API.
create policy job_submissions_select on public.job_submissions for select to authenticated
  using (public.can_view_job(job_id));
create policy job_reviews_select on public.job_reviews for select to authenticated
  using (public.can_view_job(job_id));
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_admin());

-- Tables kept from before this app (renamed *_legacy): read-only, administrators only.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename like '%\_legacy' escape '\'
  loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_admin())', t || '_admin', t);
  end loop;
end $$;

-- Helper functions used by policies must be callable by signed-in users.
grant execute on function public.is_admin(), public.is_active_user(),
  public.can_view_job(uuid), public.can_edit_job(uuid) to authenticated;
