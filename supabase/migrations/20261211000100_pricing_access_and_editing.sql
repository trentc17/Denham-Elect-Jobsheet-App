-- 1. Administrators without price access.
--    Each administrator has "Can see prices" (on by default). With it off they
--    keep every admin control but can't see pricing: job pricing, material
--    costs, hourly rates, invoice numbers, priced final PDFs, pricing changes
--    in the history, or dollar totals; and they can't approve (that needs the
--    pricing). Only an administrator who can see prices can change it.
--
-- 2. Electricians can keep editing their job after submitting it, until the
--    office approves it. Such changes are flagged for the office
--    (jobs.edited_after_submit_at) and recorded in the change log.
--
-- Safe to run more than once.

alter table public.profiles add column if not exists can_see_pricing boolean not null default true;
grant update (can_see_pricing) on public.profiles to authenticated;

alter table public.jobs add column if not exists edited_after_submit_at timestamptz;

-- Marks a job as changed by its electrician after submitting (called by save_job).
create or replace function public.flag_edited_after_submit(p_job_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.jobs set edited_after_submit_at = now()
   where id = p_job_id and status in ('submitted', 'in_review')
     and created_by = auth.uid() and not public.is_admin();
$$;
revoke all on function public.flag_edited_after_submit(uuid) from public, anon;
grant execute on function public.flag_edited_after_submit(uuid) to authenticated;

create or replace function public.can_see_pricing()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and active and can_see_pricing
  );
$$;
revoke all on function public.can_see_pricing() from public, anon;
grant execute on function public.can_see_pricing() to authenticated;

create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- auth.uid() is null for trusted server-side callers (SQL editor, service key).
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.email is distinct from old.email or new.trade_role is distinct from old.trade_role
       or new.can_see_pricing is distinct from old.can_see_pricing then
      raise exception 'Only administrators can change roles or account status'
        using errcode = '42501';
    end if;
  end if;
  -- Only an administrator who can see prices can give (or remove) price access,
  -- and an administrator without it can't create one who has it.
  if auth.uid() is not null and not public.can_see_pricing() then
    if new.can_see_pricing is distinct from old.can_see_pricing then
      raise exception 'Only an administrator who can see prices can change price access'
        using errcode = '42501';
    end if;
    if new.role = 'admin' and old.role <> 'admin' then
      new.can_see_pricing := false;
    end if;
  end if;
  -- Always keep at least one active administrator who can see prices.
  if old.role = 'admin' and old.active and old.can_see_pricing
     and (new.role <> 'admin' or not new.active or not new.can_see_pricing) then
    if (select count(*) from public.profiles
         where role = 'admin' and active and can_see_pricing and id <> old.id) = 0 then
      raise exception 'At least one active administrator must be able to see prices' using errcode = 'P0001';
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

create or replace function public.can_edit_job(p_job_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or exists (
    select 1 from public.jobs j
    where j.id = p_job_id
      and j.created_by = auth.uid()
      and j.status in ('draft', 'returned', 'submitted', 'in_review')
      and public.is_active_user()
  );
$$;

-- Electricians' own jobs stay editable until approved.
drop policy if exists jobs_update on public.jobs;
create policy jobs_update on public.jobs for update to authenticated
  using (public.is_admin() or
         (created_by = auth.uid() and status in ('draft', 'returned', 'submitted', 'in_review') and public.is_active_user()))
  with check (public.is_admin() or
         (created_by = auth.uid() and status in ('draft', 'returned', 'submitted', 'in_review') and public.is_active_user()));

-- Pricing tables: administrators who can see prices only.
drop policy if exists pricing_settings_admin on public.pricing_settings;
create policy pricing_settings_admin on public.pricing_settings for all to authenticated
  using (public.can_see_pricing()) with check (public.can_see_pricing());
drop policy if exists job_pricing_admin on public.job_pricing;
create policy job_pricing_admin on public.job_pricing for all to authenticated
  using (public.can_see_pricing()) with check (public.can_see_pricing());
drop policy if exists job_material_prices_admin on public.job_material_prices;
create policy job_material_prices_admin on public.job_material_prices for all to authenticated
  using (public.can_see_pricing()) with check (public.can_see_pricing());

-- Change log: pricing changes only for administrators who can see prices.
drop policy if exists audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_admin() and
         (table_name not in ('job_pricing', 'job_material_prices', 'pricing_settings') or public.can_see_pricing()));

-- Priced final PDFs (…/approved/…): only administrators who can see prices.
drop policy if exists job_files_select on storage.objects;
create policy job_files_select on storage.objects for select to authenticated
  using (bucket_id = 'job-files' and public.can_view_job(public.path_job_id(name))
         and (name !~ '/approved/' or public.can_see_pricing()));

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
    raise exception 'This job has been approved and can no longer be edited – ask the office to reopen it'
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

  -- An electrician changed their job after submitting it: flag it for the office.
  perform public.flag_edited_after_submit(v_id);

  select id, job_number, status, updated_at into v_row from public.jobs where id = v_id;
  return jsonb_build_object('id', v_row.id, 'jobNumber', v_row.job_number,
                            'status', v_row.status, 'updatedAt', v_row.updated_at);
end;
$$;

create or replace function public.approve_job(p_job_id uuid, p_comments text default '', p_pdf_path text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_version int;
begin
  if not public.can_see_pricing() then
    raise exception 'Approving and final PDFs need an administrator who can see prices' using errcode = '42501';
  end if;
  update public.jobs set status = 'completed', approved_at = now(), approved_by = auth.uid(),
                         reviewed_by = auth.uid(), completed_at = now()
   where id = p_job_id and status in ('submitted', 'in_review');
  if not found then
    raise exception 'Only submitted or in-review jobs can be approved' using errcode = 'P0001';
  end if;

  if p_pdf_path is not null and public.path_job_id(p_pdf_path) = p_job_id then
    select coalesce(max(version), 0) + 1 into v_version
      from public.job_attachments where job_id = p_job_id and kind = 'pdf_approved';
    insert into public.job_attachments (job_id, kind, storage_path, version)
    values (p_job_id, 'pdf_approved', p_pdf_path, v_version);
  end if;

  insert into public.job_reviews (job_id, action, comments, actor)
  values (p_job_id, 'approved', coalesce(p_comments, ''), auth.uid());
  return jsonb_build_object('id', p_job_id, 'status', 'completed');
end;
$$;

create or replace function public.add_approved_pdf(p_job_id uuid, p_pdf_path text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_version int;
begin
  if not public.can_see_pricing() then
    raise exception 'Approving and final PDFs need an administrator who can see prices' using errcode = '42501';
  end if;
  if public.path_job_id(p_pdf_path) is distinct from p_job_id then
    raise exception 'Invalid file path' using errcode = '22023';
  end if;
  select coalesce(max(version), 0) + 1 into v_version
    from public.job_attachments where job_id = p_job_id and kind = 'pdf_approved';
  insert into public.job_attachments (job_id, kind, storage_path, version)
  values (p_job_id, 'pdf_approved', p_pdf_path, v_version);
  return jsonb_build_object('id', p_job_id, 'version', v_version);
end;
$$;

create or replace function public.last_material_prices()
returns table (description text, unit_cost_ex_gst numeric, priced_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.can_see_pricing() then
    raise exception 'Price access required' using errcode = '42501';
  end if;
  return query
    select distinct on (lower(trim(m.description)))
           trim(m.description), p.unit_cost_ex_gst, p.updated_at
    from public.job_material_prices p
    join public.job_materials m on m.id = p.material_id
    where p.unit_cost_ex_gst is not null and trim(m.description) <> ''
    order by lower(trim(m.description)), p.updated_at desc;
end;
$$;

create or replace function public.dashboard_summary()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Australia/Perth';
  v_week timestamptz := date_trunc('week', v_now) at time zone 'Australia/Perth';
  v_month timestamptz := date_trunc('month', v_now) at time zone 'Australia/Perth';
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return (
    with done as (
      select j.id, j.created_by, coalesce(j.completed_at, j.approved_at) as at,
             case when public.can_see_pricing() then coalesce(p.total_inc_gst, 0) else 0 end as total
      from public.jobs j
      left join public.job_pricing p on p.job_id = j.id
      where j.status = 'completed'
    )
    select jsonb_build_object(
      'week', jsonb_build_object(
        'completed', (select count(*) from done where at >= v_week),
        'totalIncGst', (select coalesce(sum(total), 0) from done where at >= v_week),
        'submitted', (select count(*) from public.jobs where submitted_at >= v_week)),
      'month', jsonb_build_object(
        'completed', (select count(*) from done where at >= v_month),
        'totalIncGst', (select coalesce(sum(total), 0) from done where at >= v_month),
        'submitted', (select count(*) from public.jobs where submitted_at >= v_month)),
      'waiting', (select count(*) from public.jobs where status in ('submitted', 'in_review')),
      'byElectrician', coalesce((
        select jsonb_agg(x order by x ->> 'name') from (
          select jsonb_build_object(
            'name', coalesce(nullif(pr.full_name, ''), pr.email),
            'completedMonth', count(*) filter (where d.at >= v_month),
            'totalMonth', coalesce(sum(d.total) filter (where d.at >= v_month), 0),
            'completedWeek', count(*) filter (where d.at >= v_week)
          ) as x
          from done d join public.profiles pr on pr.id = d.created_by
          group by pr.id, pr.full_name, pr.email
          having count(*) filter (where d.at >= v_month) > 0
        ) t), '[]'::jsonb)
    )
  );
end;
$$;

-- The job document now says when the electrician changed it after submitting.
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
    'editedAfterSubmitAt', j.edited_after_submit_at,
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
