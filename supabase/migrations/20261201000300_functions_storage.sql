-- Denham Electrical job sheet — API functions, workflow and file storage

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------
create or replace function public.to_num(p text)
returns numeric language plpgsql immutable set search_path = ''
as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  return replace(btrim(p), ',', '')::numeric;
exception when others then
  return null;
end;
$$;

create or replace function public.to_date_or_null(p text)
returns date language plpgsql immutable set search_path = ''
as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  return p::date;
exception when others then
  return null;
end;
$$;

-- Storage paths always start with the job id: "<job-uuid>/<folder>/<file>"
create or replace function public.path_job_id(p_name text)
returns uuid language sql immutable set search_path = ''
as $$
  select case
    when p_name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
    then substring(p_name from 1 for 36)::uuid
  end;
$$;

-- ---------------------------------------------------------------------------
-- get_job: the whole job sheet as one JSON document (no pricing).
-- Runs with the caller's rights, so Row Level Security applies.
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
        'id', l.id, 'date', coalesce(l.work_date::text, ''), 'name', l.name,
        'start', l.start_time, 'finish', l.finish_time, 'travel', l.travel,
        'totalHours', l.total_hours) order by l.position, l.created_at)
      from public.job_labour l where l.job_id = j.id), '[]'::jsonb),
    'materials', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'quantity', m.quantity, 'description', m.description,
        'supplier', m.supplier) order by m.position, m.created_at)
      from public.job_materials m where m.job_id = j.id), '[]'::jsonb),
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

-- ---------------------------------------------------------------------------
-- save_job: create or update a job sheet from the JSON document produced by
-- the app, in one transaction. Runs with the caller's rights.
-- ---------------------------------------------------------------------------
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

  insert into public.job_labour as l (id, job_id, position, work_date, name, start_time, finish_time, travel, total_hours)
  select (e ->> 'id')::uuid, v_id, (ord - 1)::int, public.to_date_or_null(e ->> 'date'),
         coalesce(e ->> 'name', ''), coalesce(e ->> 'start', ''), coalesce(e ->> 'finish', ''),
         coalesce(e ->> 'travel', ''), coalesce(e ->> 'totalHours', '')
  from jsonb_array_elements(coalesce(p_job -> 'labour', '[]')) with ordinality as t(e, ord)
  on conflict (id) do update set
    position = excluded.position, work_date = excluded.work_date, name = excluded.name,
    start_time = excluded.start_time, finish_time = excluded.finish_time,
    travel = excluded.travel, total_hours = excluded.total_hours
  where l.job_id = excluded.job_id
    and (l.position, l.work_date, l.name, l.start_time, l.finish_time, l.travel, l.total_hours)
        is distinct from
        (excluded.position, excluded.work_date, excluded.name, excluded.start_time,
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

-- ---------------------------------------------------------------------------
-- Workflow (security definer: status can only change through these)
-- ---------------------------------------------------------------------------

-- Electrician submits a draft (or a returned job). Idempotent: submitting a
-- job that is already submitted returns its current state without creating a
-- second submission.
create or replace function public.submit_job(p_job_id uuid, p_pdf_path text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_job public.jobs;
  v_version int;
begin
  select * into v_job from public.jobs where id = p_job_id for update;
  if not found or v_job.created_by <> auth.uid() or not public.is_active_user() then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  if v_job.status not in ('draft', 'returned') then
    return jsonb_build_object('id', v_job.id, 'status', v_job.status, 'jobNumber', v_job.job_number,
                              'submittedAt', v_job.submitted_at, 'alreadySubmitted', true);
  end if;

  if not v_job.declaration_confirmed then
    raise exception 'Please confirm the declaration before submitting' using errcode = 'P0001';
  end if;

  v_version := v_job.submission_version + 1;

  update public.jobs
     set status = 'submitted', submitted_at = now(), submitted_by = auth.uid(),
         submission_version = v_version, return_comments = ''
   where id = p_job_id;

  insert into public.job_submissions (job_id, version, submitted_by, snapshot)
  values (p_job_id, v_version, auth.uid(), public.get_job(p_job_id));

  if p_pdf_path is not null and public.path_job_id(p_pdf_path) = p_job_id then
    insert into public.job_attachments (job_id, kind, storage_path, version)
    values (p_job_id, 'pdf_submitted', p_pdf_path, v_version);
  end if;

  insert into public.job_reviews (job_id, action, actor) values (p_job_id, 'submitted', auth.uid());

  return jsonb_build_object('id', p_job_id, 'status', 'submitted', 'jobNumber', v_job.job_number,
                            'submittedAt', now(), 'version', v_version, 'alreadySubmitted', false);
end;
$$;

create or replace function public.start_review(p_job_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_status public.job_status;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  update public.jobs set status = 'in_review', reviewed_by = auth.uid()
   where id = p_job_id and status = 'submitted'
  returning status into v_status;
  if found then
    insert into public.job_reviews (job_id, action, actor) values (p_job_id, 'review_started', auth.uid());
  else
    select status into v_status from public.jobs where id = p_job_id;
  end if;
  return jsonb_build_object('id', p_job_id, 'status', v_status);
end;
$$;

create or replace function public.return_job(p_job_id uuid, p_comments text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if coalesce(btrim(p_comments), '') = '' then
    raise exception 'Please explain what needs correcting' using errcode = 'P0001';
  end if;
  update public.jobs set status = 'returned', return_comments = p_comments, reviewed_by = auth.uid()
   where id = p_job_id and status in ('submitted', 'in_review', 'approved');
  if not found then
    raise exception 'Only submitted, in-review or approved jobs can be returned' using errcode = 'P0001';
  end if;
  insert into public.job_reviews (job_id, action, comments, actor)
  values (p_job_id, 'returned', p_comments, auth.uid());
  return jsonb_build_object('id', p_job_id, 'status', 'returned');
end;
$$;

create or replace function public.approve_job(p_job_id uuid, p_comments text default '', p_pdf_path text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_version int;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  update public.jobs set status = 'approved', approved_at = now(), approved_by = auth.uid(),
                         reviewed_by = auth.uid()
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
  return jsonb_build_object('id', p_job_id, 'status', 'approved');
end;
$$;

create or replace function public.complete_job(p_job_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  update public.jobs set status = 'completed', completed_at = now()
   where id = p_job_id and status = 'approved';
  if not found then
    raise exception 'Only approved jobs can be marked completed' using errcode = 'P0001';
  end if;
  insert into public.job_reviews (job_id, action, actor) values (p_job_id, 'completed', auth.uid());
  return jsonb_build_object('id', p_job_id, 'status', 'completed');
end;
$$;

-- Record a regenerated approved PDF (e.g. after a pricing correction).
create or replace function public.add_approved_pdf(p_job_id uuid, p_pdf_path text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_version int;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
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

-- ---------------------------------------------------------------------------
-- Import jobs saved by the earlier prototype (jobs_legacy.job_data).
-- Drawn site maps stored inline in the prototype are not imported.
-- ---------------------------------------------------------------------------
create or replace function public.import_legacy_jobs()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  rec record;
  v_new uuid;
  v_count int := 0;
  groups text[] := array['int', 'ext', 'swb', 'test'];
  jd jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'jobs_legacy' and column_name = 'job_data') then
    return 0; -- no prototype jobs to import
  end if;

  for rec in execute
    'select l.id, l.created_by, l.job_data, l.created_at from public.jobs_legacy l
      where not exists (select 1 from public.jobs j where j.legacy_id = l.id)
        and exists (select 1 from public.profiles p where p.id = l.created_by)'
  loop
    jd := coalesce(rec.job_data, '{}');
    v_new := gen_random_uuid();

    insert into public.jobs (id, created_by, legacy_id, created_at, meter_number, tradesperson,
      client_order, safety_certificate, address, job_date, description, email,
      tradesman_hours, senior_apprentice_hours, apprentice_hours,
      earth_resistance, earth_fault_loop, rcd_trip_time, men_an, men_ae, men_ne,
      comments, map_notes, declaration_confirmed)
    values (v_new, rec.created_by, rec.id, coalesce(rec.created_at, now()),
      coalesce(jd #>> '{job,meterNumber}', ''), coalesce(jd #>> '{job,tradesperson}', ''),
      coalesce(jd #>> '{job,clientOrder}', ''), coalesce(jd #>> '{job,safetyCertificate}', ''),
      coalesce(jd #>> '{job,address}', ''), public.to_date_or_null(jd #>> '{job,jobDate}'),
      coalesce(jd #>> '{job,description}', ''), coalesce(jd #>> '{job,email}', ''),
      public.to_num(jd #>> '{job,tradesmanHours}'), public.to_num(jd #>> '{job,seniorApprenticeHours}'),
      public.to_num(jd #>> '{job,apprenticeHours}'),
      coalesce(jd #>> '{checks,earthResistance}', ''), coalesce(jd #>> '{checks,earthFaultLoop}', ''),
      coalesce(jd #>> '{checks,rcdTripTime}', ''), coalesce(jd #>> '{checks,menAN}', ''),
      coalesce(jd #>> '{checks,menAE}', ''), coalesce(jd #>> '{checks,menNE}', ''),
      coalesce(jd #>> '{checks,comments}', ''), coalesce(jd #>> '{checks,mapNotes}', ''),
      coalesce((jd ->> 'declaration')::boolean, false));

    insert into public.job_labour (job_id, position, work_date, name, start_time, finish_time, travel, total_hours)
    select v_new, (ord - 1)::int, public.to_date_or_null(e ->> 'date'), coalesce(e ->> 'name', ''),
           coalesce(e ->> 'start', ''), coalesce(e ->> 'finish', ''), coalesce(e ->> 'travel', ''),
           coalesce(e ->> 'totalHours', '')
    from jsonb_array_elements(coalesce(jd #> '{job,labour}', '[]')) with ordinality t(e, ord);

    insert into public.job_materials (job_id, position, quantity, description, supplier)
    select v_new, (ord - 1)::int, coalesce(e ->> 'quantity', ''), coalesce(e ->> 'description', ''),
           coalesce(e ->> 'supplier', '')
    from jsonb_array_elements(coalesce(jd #> '{job,materials}', '[]')) with ordinality t(e, ord);

    insert into public.job_check_results (job_id, item_id, result)
    select v_new,
           groups[split_part(k, '-', 1)::int + 1] || '-' || (split_part(k, '-', 2)::int + 1),
           (v #>> '{}')::public.check_result
    from jsonb_each(coalesce(jd #> '{checks,results}', '{}')) t(k, v)
    where k ~ '^[0-3]-[0-9]+$' and v #>> '{}' in ('OK', 'N/A');

    insert into public.job_signatures (job_id, party, name_position, signed_date)
    values
      (v_new, 'denham', coalesce(nullif(jd #>> '{job,denhamNamePosition}', ''), jd #>> '{job,denhamSigned}', ''),
       public.to_date_or_null(jd #>> '{job,denhamDate}')),
      (v_new, 'client', coalesce(nullif(jd #>> '{job,clientNamePosition}', ''), jd #>> '{job,clientSigned}', ''),
       public.to_date_or_null(jd #>> '{job,clientDate}'));

    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

grant execute on function
  public.get_job(uuid), public.save_job(jsonb), public.submit_job(uuid, text),
  public.start_review(uuid), public.return_job(uuid, text), public.approve_job(uuid, text, text),
  public.complete_job(uuid), public.add_approved_pdf(uuid, text), public.import_legacy_jobs(),
  public.to_num(text), public.to_date_or_null(text), public.path_job_id(text)
to authenticated;

-- ---------------------------------------------------------------------------
-- File storage: one private bucket, files grouped by job id.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('job-files', 'job-files', false, 15728640,
        array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy job_files_select on storage.objects for select to authenticated
  using (bucket_id = 'job-files' and public.can_view_job(public.path_job_id(name)));

create policy job_files_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'job-files'
    and public.can_edit_job(public.path_job_id(name))
    and (name !~ '/approved/' or public.is_admin())
  );

create policy job_files_update on storage.objects for update to authenticated
  using (
    bucket_id = 'job-files'
    and public.can_edit_job(public.path_job_id(name))
    and (name !~ '/(approved|submitted)/' or public.is_admin())
  )
  with check (
    bucket_id = 'job-files'
    and public.can_edit_job(public.path_job_id(name))
    and (name !~ '/(approved|submitted)/' or public.is_admin())
  );

create policy job_files_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'job-files'
    and public.can_edit_job(public.path_job_id(name))
    and (name !~ '/(approved|submitted)/' or public.is_admin())
  );
