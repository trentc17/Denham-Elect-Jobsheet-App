-- Cloud storage breakdown for Settings → Cloud storage (administrators).
--
--  * files that belong to jobs, per job (job number, status, size)
--  * "leftover" files whose job no longer exists (e.g. deleted before files
--    were cleaned up) – safe to remove
--  * finished (approved/completed) jobs whose photos and PDFs can be freed
--
-- Safe to run more than once.

create or replace function public.storage_details()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return (
    with files as (
      select o.name, coalesce((o.metadata ->> 'size')::bigint, 0) as bytes,
             public.path_job_id(o.name) as job_id
      from storage.objects o
      where o.bucket_id = 'job-files'
    ),
    tagged as (
      select f.*, j.id is not null as has_job, j.job_number, j.status, j.client_order, j.address
      from files f
      left join public.jobs j on j.id = f.job_id
    )
    select jsonb_build_object(
      'totalBytes', coalesce(sum(bytes), 0),
      'fileCount', count(*),
      'jobCount', count(distinct job_id) filter (where has_job),
      'leftover', jsonb_build_object(
        'count', count(*) filter (where not has_job),
        'bytes', coalesce(sum(bytes) filter (where not has_job), 0),
        'paths', coalesce(jsonb_agg(name) filter (where not has_job), '[]'::jsonb)
      ),
      'jobs', coalesce((
        select jsonb_agg(x order by x ->> 'jobNumber') from (
          select jsonb_build_object(
            'id', t.job_id, 'jobNumber', t.job_number, 'status', t.status,
            'title', coalesce(nullif(trim(t.client_order), ''), nullif(trim(t.address), ''), 'Untitled job'),
            'files', count(*), 'bytes', sum(t.bytes),
            'freeableFiles', count(*) filter (where t.status in ('approved', 'completed') and t.name ~ '/(photos|submitted|approved)/'),
            'freeableBytes', coalesce(sum(t.bytes) filter (where t.status in ('approved', 'completed') and t.name ~ '/(photos|submitted|approved)/'), 0)
          ) as x
          from tagged t where t.has_job
          group by t.job_id, t.job_number, t.status, t.client_order, t.address
        ) per_job
      ), '[]'::jsonb)
    )
    from tagged
  );
end;
$$;

revoke all on function public.storage_details() from public, anon;
grant execute on function public.storage_details() to authenticated;
