-- Approving a job now completes it (the separate "Approved" stage is gone).
--
--  * approve_job()  – submitted / in review → completed (still records approval)
--  * complete_job() – kept for compatibility; does nothing if already completed
--  * reopen_job()   – completed → in review, to fix and approve again
--  * return_job()   – submitted / in review jobs (reopen a completed job first)
--  * existing approved jobs are moved to completed
--
-- Safe to run more than once.

create or replace function public.approve_job(p_job_id uuid, p_comments text default '', p_pdf_path text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_version int;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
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

create or replace function public.complete_job(p_job_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_status public.job_status;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select status into v_status from public.jobs where id = p_job_id for update;
  if v_status = 'completed' then
    return jsonb_build_object('id', p_job_id, 'status', 'completed', 'alreadyCompleted', true);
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

create or replace function public.reopen_job(p_job_id uuid, p_comments text default '')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  update public.jobs set status = 'in_review', completed_at = null
   where id = p_job_id and status in ('completed', 'approved');
  if not found then
    raise exception 'Only completed jobs can be reopened' using errcode = 'P0001';
  end if;
  insert into public.job_reviews (job_id, action, actor, comments)
  values (p_job_id, 'reopened', auth.uid(), coalesce(trim(p_comments), ''));
  return jsonb_build_object('id', p_job_id, 'status', 'in_review');
end;
$$;

-- Move any job still sitting in "Approved" to "Completed".
update public.jobs
   set status = 'completed', completed_at = coalesce(completed_at, approved_at, now())
 where status = 'approved';
