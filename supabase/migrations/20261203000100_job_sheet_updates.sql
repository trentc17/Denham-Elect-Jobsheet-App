-- Job sheet updates (December 2026)
--
--  * Users get a trade role (tradesman / senior apprentice / junior apprentice)
--    so each person's labour hours add up against the right labour line.
--  * Labour rows can be linked to a team member (worker_id).
--  * Sundries: flat charges with no GST, entered by electricians.
--  * Materials are priced per item, excluding GST (unit_cost_ex_gst); the line
--    total is quantity × unit cost.
--  * Invoice number on the priced job sheet (administrators only).
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Trade role on profiles
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists trade_role text;
alter table public.profiles drop constraint if exists profiles_trade_role_check;
alter table public.profiles add constraint profiles_trade_role_check
  check (trade_role is null or trade_role in ('tradesman', 'senior_apprentice', 'apprentice'));

grant update (trade_role) on public.profiles to authenticated;

-- Only administrators change roles, trade roles or account status.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- auth.uid() is null for trusted server-side callers (SQL editor, service key).
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.email is distinct from old.email or new.trade_role is distinct from old.trade_role then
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

-- The team list (names and trade roles of active users) for the labour picker.
-- Electricians can't read other people's profiles directly, so this exposes
-- only what the job sheet needs.
create or replace function public.team_members()
returns table (id uuid, full_name text, trade_role text)
language sql stable security definer set search_path = ''
as $$
  select p.id, coalesce(nullif(p.full_name, ''), p.email), p.trade_role
  from public.profiles p
  where p.active and public.is_active_user()
  order by 2;
$$;
revoke all on function public.team_members() from public, anon;
grant execute on function public.team_members() to authenticated;

-- ---------------------------------------------------------------------------
-- Labour rows linked to a team member
-- ---------------------------------------------------------------------------
alter table public.job_labour add column if not exists worker_id uuid
  references public.profiles (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Sundries
-- ---------------------------------------------------------------------------
create table if not exists public.job_sundries (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references public.jobs (id) on delete cascade,
  position     integer not null default 0,
  description  text not null default '',
  amount       numeric(12,2),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists job_sundries_job_idx on public.job_sundries (job_id);

alter table public.job_sundries enable row level security;
revoke all on public.job_sundries from anon;
grant select, insert, update, delete on public.job_sundries to authenticated;
grant all privileges on public.job_sundries to service_role;

drop policy if exists job_sundries_select on public.job_sundries;
drop policy if exists job_sundries_insert on public.job_sundries;
drop policy if exists job_sundries_update on public.job_sundries;
drop policy if exists job_sundries_delete on public.job_sundries;
create policy job_sundries_select on public.job_sundries for select to authenticated
  using (public.can_view_job(job_id));
create policy job_sundries_insert on public.job_sundries for insert to authenticated
  with check (public.can_edit_job(job_id));
create policy job_sundries_update on public.job_sundries for update to authenticated
  using (public.can_edit_job(job_id)) with check (public.can_edit_job(job_id));
create policy job_sundries_delete on public.job_sundries for delete to authenticated
  using (public.can_edit_job(job_id));

drop trigger if exists job_sundries_touch on public.job_sundries;
create trigger job_sundries_touch before update on public.job_sundries
  for each row execute function public.touch_updated_at();
drop trigger if exists job_sundries_bump_job on public.job_sundries;
create trigger job_sundries_bump_job after insert or update or delete on public.job_sundries
  for each row execute function public.bump_parent_job();
drop trigger if exists job_sundries_audit on public.job_sundries;
create trigger job_sundries_audit after insert or update or delete on public.job_sundries
  for each row execute function public.audit_change();

-- ---------------------------------------------------------------------------
-- Pricing: per-item material cost (ex GST), invoice number, sundries total
-- ---------------------------------------------------------------------------
alter table public.job_material_prices add column if not exists unit_cost_ex_gst numeric(12,2);
alter table public.job_pricing add column if not exists invoice_number text not null default '';
alter table public.job_pricing add column if not exists sundries_total numeric(12,2);

-- ---------------------------------------------------------------------------
-- Job document read/write, now including worker links and sundries
-- ---------------------------------------------------------------------------
create or replace function public.get_job(p_job_id uuid)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'id', j.id,
    'jobNumber', j.job_number,
    'status', j.status,
    'createdBy', j.created_by,
    'creatorName', coalesce(nullif(p.full_name, ''), p.email, ''),
    'createdAt', j.created_at,
    'updatedAt', j.updated_at,
    'submittedAt', j.submitted_at,
    'submissionVersion', j.submission_version,
    'approvedAt', j.approved_at,
    'completedAt', j.completed_at,
    'returnComments', j.return_comments,
    'details', jsonb_build_object(
      'meterNumber', j.meter_number,
      'tradesperson', j.tradesperson,
      'clientOrder', j.client_order,
      'safetyCertificate', j.safety_certificate,
      'address', j.address,
      'jobDate', coalesce(j.job_date::text, ''),
      'description', j.description,
      'email', j.email
    ),
    'hours', jsonb_build_object(
      'tradesman', coalesce(trim_scale(j.tradesman_hours)::text, ''),
      'seniorApprentice', coalesce(trim_scale(j.senior_apprentice_hours)::text, ''),
      'apprentice', coalesce(trim_scale(j.apprentice_hours)::text, '')
    ),
    'labour', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'date', coalesce(l.work_date::text, ''), 'name', l.name, 'workerId', l.worker_id,
        'start', l.start_time, 'finish', l.finish_time, 'travel', l.travel,
        'totalHours', l.total_hours) order by l.position, l.created_at)
      from public.job_labour l where l.job_id = j.id), '[]'::jsonb),
    'materials', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'quantity', m.quantity, 'description', m.description,
        'supplier', m.supplier) order by m.position, m.created_at)
      from public.job_materials m where m.job_id = j.id), '[]'::jsonb),
    'sundries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', su.id, 'description', su.description,
        'amount', coalesce(trim_scale(su.amount)::text, '')) order by su.position, su.created_at)
      from public.job_sundries su where su.job_id = j.id), '[]'::jsonb),
    'checks', jsonb_build_object(
      'results', coalesce((
        select jsonb_object_agg(c.item_id, c.result)
        from public.job_check_results c where c.job_id = j.id), '{}'::jsonb),
      'readings', jsonb_build_object(
        'earthResistance', j.earth_resistance,
        'earthFaultLoop', j.earth_fault_loop,
        'rcdTripTime', j.rcd_trip_time,
        'menAN', j.men_an, 'menAE', j.men_ae, 'menNE', j.men_ne),
      'comments', j.comments
    ),
    'map', jsonb_build_object(
      'notes', j.map_notes,
      'image', (select a.storage_path from public.job_attachments a
                where a.job_id = j.id and a.kind = 'map' limit 1)
    ),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'path', a.storage_path, 'caption', a.caption)
                       order by a.position, a.created_at)
      from public.job_attachments a where a.job_id = j.id and a.kind = 'photo'), '[]'::jsonb),
    'signatures', jsonb_build_object(
      'denham', coalesce((
        select jsonb_build_object('namePosition', s.name_position,
                                  'date', coalesce(s.signed_date::text, ''), 'image', s.storage_path)
        from public.job_signatures s where s.job_id = j.id and s.party = 'denham'),
        jsonb_build_object('namePosition', '', 'date', '', 'image', null)),
      'client', coalesce((
        select jsonb_build_object('namePosition', s.name_position,
                                  'date', coalesce(s.signed_date::text, ''), 'image', s.storage_path)
        from public.job_signatures s where s.job_id = j.id and s.party = 'client'),
        jsonb_build_object('namePosition', '', 'date', '', 'image', null))
    ),
    'declaration', j.declaration_confirmed,
    'pdfs', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'path', a.storage_path,
                                          'version', a.version, 'createdAt', a.created_at)
                       order by a.created_at desc)
      from public.job_attachments a
      where a.job_id = j.id and a.kind in ('pdf_submitted', 'pdf_approved')), '[]'::jsonb)
  )
  from public.jobs j
  left join public.profiles p on p.id = j.created_by
  where j.id = p_job_id;
$$;

create or replace function public.save_job(p_job jsonb)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid := (p_job ->> 'id')::uuid;
  d jsonb := coalesce(p_job -> 'details', '{}');
  h jsonb := coalesce(p_job -> 'hours', '{}');
  c jsonb := coalesce(p_job -> 'checks', '{}');
  r jsonb := coalesce(p_job -> 'checks' -> 'readings', '{}');
  v_row record;
begin
  if v_id is null then
    raise exception 'Job id is required' using errcode = '22023';
  end if;

  if exists (select 1 from public.jobs where id = v_id) and not public.can_edit_job(v_id) then
    raise exception 'This job has been submitted and can no longer be edited'
      using errcode = '42501', hint = 'job_locked';
  end if;

  insert into public.jobs as j (
    id, meter_number, tradesperson, client_order, safety_certificate, address, job_date,
    description, email, tradesman_hours, senior_apprentice_hours, apprentice_hours,
    earth_resistance, earth_fault_loop, rcd_trip_time, men_an, men_ae, men_ne,
    comments, map_notes, declaration_confirmed)
  values (
    v_id,
    coalesce(d ->> 'meterNumber', ''), coalesce(d ->> 'tradesperson', ''),
    coalesce(d ->> 'clientOrder', ''), coalesce(d ->> 'safetyCertificate', ''),
    coalesce(d ->> 'address', ''), public.to_date_or_null(d ->> 'jobDate'),
    coalesce(d ->> 'description', ''), coalesce(d ->> 'email', ''),
    public.to_num(h ->> 'tradesman'), public.to_num(h ->> 'seniorApprentice'),
    public.to_num(h ->> 'apprentice'),
    coalesce(r ->> 'earthResistance', ''), coalesce(r ->> 'earthFaultLoop', ''),
    coalesce(r ->> 'rcdTripTime', ''), coalesce(r ->> 'menAN', ''),
    coalesce(r ->> 'menAE', ''), coalesce(r ->> 'menNE', ''),
    coalesce(c ->> 'comments', ''), coalesce(p_job -> 'map' ->> 'notes', ''),
    coalesce((p_job ->> 'declaration')::boolean, false))
  on conflict (id) do update set
    meter_number = excluded.meter_number, tradesperson = excluded.tradesperson,
    client_order = excluded.client_order, safety_certificate = excluded.safety_certificate,
    address = excluded.address, job_date = excluded.job_date,
    description = excluded.description, email = excluded.email,
    tradesman_hours = excluded.tradesman_hours,
    senior_apprentice_hours = excluded.senior_apprentice_hours,
    apprentice_hours = excluded.apprentice_hours,
    earth_resistance = excluded.earth_resistance, earth_fault_loop = excluded.earth_fault_loop,
    rcd_trip_time = excluded.rcd_trip_time, men_an = excluded.men_an,
    men_ae = excluded.men_ae, men_ne = excluded.men_ne,
    comments = excluded.comments, map_notes = excluded.map_notes,
    declaration_confirmed = excluded.declaration_confirmed
  where (j.meter_number, j.tradesperson, j.client_order, j.safety_certificate, j.address,
         j.job_date, j.description, j.email, j.tradesman_hours, j.senior_apprentice_hours,
         j.apprentice_hours, j.earth_resistance, j.earth_fault_loop, j.rcd_trip_time, j.men_an,
         j.men_ae, j.men_ne, j.comments, j.map_notes, j.declaration_confirmed)
    is distinct from
        (excluded.meter_number, excluded.tradesperson, excluded.client_order,
         excluded.safety_certificate, excluded.address, excluded.job_date, excluded.description,
         excluded.email, excluded.tradesman_hours, excluded.senior_apprentice_hours,
         excluded.apprentice_hours, excluded.earth_resistance, excluded.earth_fault_loop,
         excluded.rcd_trip_time, excluded.men_an, excluded.men_ae, excluded.men_ne,
         excluded.comments, excluded.map_notes, excluded.declaration_confirmed);

  -- Labour rows
  delete from public.job_labour l
  where l.job_id = v_id
    and l.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(coalesce(p_job -> 'labour', '[]')) e);

  insert into public.job_labour as l (id, job_id, position, work_date, name, worker_id, start_time, finish_time, travel, total_hours)
  select (e ->> 'id')::uuid, v_id, (ord - 1)::int, public.to_date_or_null(e ->> 'date'),
         coalesce(e ->> 'name', ''),
         nullif(e ->> 'workerId', '')::uuid,
         coalesce(e ->> 'start', ''), coalesce(e ->> 'finish', ''),
         coalesce(e ->> 'travel', ''), coalesce(e ->> 'totalHours', '')
  from jsonb_array_elements(coalesce(p_job -> 'labour', '[]')) with ordinality as t(e, ord)
  on conflict (id) do update set
    position = excluded.position, work_date = excluded.work_date, name = excluded.name,
    worker_id = excluded.worker_id, start_time = excluded.start_time, finish_time = excluded.finish_time,
    travel = excluded.travel, total_hours = excluded.total_hours
  where l.job_id = excluded.job_id
    and (l.position, l.work_date, l.name, l.worker_id, l.start_time, l.finish_time, l.travel, l.total_hours)
        is distinct from
        (excluded.position, excluded.work_date, excluded.name, excluded.worker_id, excluded.start_time,
         excluded.finish_time, excluded.travel, excluded.total_hours);

  -- Materials
  delete from public.job_materials m
  where m.job_id = v_id
    and m.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(coalesce(p_job -> 'materials', '[]')) e);

  insert into public.job_materials as m (id, job_id, position, quantity, description, supplier)
  select (e ->> 'id')::uuid, v_id, (ord - 1)::int, coalesce(e ->> 'quantity', ''),
         coalesce(e ->> 'description', ''), coalesce(e ->> 'supplier', '')
  from jsonb_array_elements(coalesce(p_job -> 'materials', '[]')) with ordinality as t(e, ord)
  on conflict (id) do update set
    position = excluded.position, quantity = excluded.quantity,
    description = excluded.description, supplier = excluded.supplier
  where m.job_id = excluded.job_id
    and (m.position, m.quantity, m.description, m.supplier)
        is distinct from (excluded.position, excluded.quantity, excluded.description, excluded.supplier);

  -- Sundries (flat charges, no GST)
  delete from public.job_sundries su
  where su.job_id = v_id
    and su.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(coalesce(p_job -> 'sundries', '[]')) e);

  insert into public.job_sundries as su (id, job_id, position, description, amount)
  select (e ->> 'id')::uuid, v_id, (ord - 1)::int, coalesce(e ->> 'description', ''),
         public.to_num(e ->> 'amount')
  from jsonb_array_elements(coalesce(p_job -> 'sundries', '[]')) with ordinality as t(e, ord)
  on conflict (id) do update set
    position = excluded.position, description = excluded.description, amount = excluded.amount
  where su.job_id = excluded.job_id
    and (su.position, su.description, su.amount)
        is distinct from (excluded.position, excluded.description, excluded.amount);

  -- Checklist results
  delete from public.job_check_results cr
  where cr.job_id = v_id
    and not (coalesce(c -> 'results', '{}') ? cr.item_id
             and coalesce(c -> 'results', '{}') ->> cr.item_id in ('OK', 'N/A'));

  insert into public.job_check_results as cr (job_id, item_id, result)
  select v_id, k, (v #>> '{}')::public.check_result
  from jsonb_each(coalesce(c -> 'results', '{}')) as t(k, v)
  where v #>> '{}' in ('OK', 'N/A')
  on conflict (job_id, item_id) do update set result = excluded.result
  where cr.result is distinct from excluded.result;

  -- Signatures
  insert into public.job_signatures as s (job_id, party, name_position, signed_date, storage_path)
  select v_id, party,
         coalesce(p_job -> 'signatures' -> party ->> 'namePosition', ''),
         public.to_date_or_null(p_job -> 'signatures' -> party ->> 'date'),
         nullif(p_job -> 'signatures' -> party ->> 'image', '')
  from unnest(array['denham', 'client']) as party
  on conflict (job_id, party) do update set
    name_position = excluded.name_position, signed_date = excluded.signed_date,
    storage_path = excluded.storage_path
  where (s.name_position, s.signed_date, s.storage_path)
        is distinct from (excluded.name_position, excluded.signed_date, excluded.storage_path);

  -- Photos
  delete from public.job_attachments a
  where a.job_id = v_id and a.kind = 'photo'
    and a.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(coalesce(p_job -> 'photos', '[]')) e);

  insert into public.job_attachments as a (id, job_id, kind, storage_path, caption, position)
  select (e ->> 'id')::uuid, v_id, 'photo', e ->> 'path', coalesce(e ->> 'caption', ''), (ord - 1)::int
  from jsonb_array_elements(coalesce(p_job -> 'photos', '[]')) with ordinality as t(e, ord)
  where coalesce(e ->> 'path', '') <> ''
  on conflict (id) do update set
    storage_path = excluded.storage_path, caption = excluded.caption, position = excluded.position
  where a.job_id = excluded.job_id
    and (a.storage_path, a.caption, a.position)
        is distinct from (excluded.storage_path, excluded.caption, excluded.position);

  -- Site map drawing
  if coalesce(p_job -> 'map' ->> 'image', '') = '' then
    delete from public.job_attachments where job_id = v_id and kind = 'map';
  else
    insert into public.job_attachments as a (job_id, kind, storage_path)
    values (v_id, 'map', p_job -> 'map' ->> 'image')
    on conflict (job_id) where kind = 'map' do update set storage_path = excluded.storage_path
    where a.storage_path is distinct from excluded.storage_path;
  end if;

  select id, job_number, status, updated_at into v_row from public.jobs where id = v_id;
  return jsonb_build_object('id', v_row.id, 'jobNumber', v_row.job_number,
                            'status', v_row.status, 'updatedAt', v_row.updated_at);
end;
$$;

grant execute on function public.get_job(uuid), public.save_job(jsonb) to authenticated;
