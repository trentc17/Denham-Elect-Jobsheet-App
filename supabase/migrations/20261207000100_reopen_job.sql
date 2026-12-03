-- Reopen a completed job so a mistake can be fixed (administrators).
-- Moves it back to Approved: pricing unlocks, it can be corrected, returned
-- to the electrician, re-priced and the final PDF regenerated, then marked
-- completed again. Recorded in the job's history with the reason.
--
-- Safe to run more than once.

create or replace function public.reopen_job(p_job_id uuid, p_comments text default '')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  update public.jobs set status = 'approved', completed_at = null
   where id = p_job_id and status = 'completed';
  if not found then
    raise exception 'Only completed jobs can be reopened' using errcode = 'P0001';
  end if;
  insert into public.job_reviews (job_id, action, actor, comments)
  values (p_job_id, 'reopened', auth.uid(), coalesce(trim(p_comments), ''));
  return jsonb_build_object('id', p_job_id, 'status', 'approved');
end;
$$;

revoke all on function public.reopen_job(uuid, text) from public, anon;
grant execute on function public.reopen_job(uuid, text) to authenticated;
