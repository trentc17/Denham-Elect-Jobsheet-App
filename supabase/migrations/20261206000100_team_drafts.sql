-- Team drafts: anyone on the team can see drafts started by others and take
-- one over to finish and submit it.
--
--  * team_drafts()          – every draft job sheet (active users)
--  * take_over_draft(job)   – make the caller the owner of a draft so they can
--                             edit and submit it; recorded in the job history
--
-- Safe to run more than once.

alter table public.job_reviews drop constraint if exists job_reviews_action_check;
alter table public.job_reviews add constraint job_reviews_action_check check (action in
  ('submitted', 'review_started', 'returned', 'approved', 'completed', 'reopened', 'files_removed', 'taken_over'));

create or replace function public.team_drafts()
returns table (
  id uuid, job_number text, client_order text, address text, job_date date,
  updated_at timestamptz, created_by uuid, creator_name text
)
language sql stable security definer set search_path = ''
as $$
  select j.id, j.job_number, j.client_order, j.address, j.job_date, j.updated_at, j.created_by,
         coalesce(nullif(p.full_name, ''), p.email)
  from public.jobs j
  join public.profiles p on p.id = j.created_by
  where j.status = 'draft' and public.is_active_user()
  order by j.updated_at desc;
$$;

create or replace function public.take_over_draft(p_job_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_job public.jobs;
  v_from text;
begin
  if not public.is_active_user() then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  select * into v_job from public.jobs where id = p_job_id for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_job.status <> 'draft' then
    raise exception 'Only drafts can be taken over – this job has already been submitted'
      using errcode = 'P0001';
  end if;
  if v_job.created_by = auth.uid() then
    return jsonb_build_object('id', v_job.id, 'jobNumber', v_job.job_number, 'alreadyYours', true);
  end if;

  select coalesce(nullif(full_name, ''), email) into v_from from public.profiles where id = v_job.created_by;
  update public.jobs set created_by = auth.uid() where id = p_job_id;
  insert into public.job_reviews (job_id, action, actor, comments)
  values (p_job_id, 'taken_over', auth.uid(), 'Taken over from ' || coalesce(v_from, 'another user'));

  return jsonb_build_object('id', v_job.id, 'jobNumber', v_job.job_number, 'alreadyYours', false, 'from', v_from);
end;
$$;

revoke all on function public.team_drafts(), public.take_over_draft(uuid) from public, anon;
grant execute on function public.team_drafts(), public.take_over_draft(uuid) to authenticated;
