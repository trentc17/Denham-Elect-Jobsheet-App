-- Support for running on the Supabase Free plan:
--  * keep_alive()          – called on a schedule so the project isn't paused for inactivity
--  * storage_usage()       – how much of the file storage allowance is in use (admins)
--  * job_files_summary()   – photos/PDFs held for one job and their size (admins)
--  * free_job_storage()    – remove a finished job's photos and PDFs, keeping the record (admins)

-- ---------------------------------------------------------------------------
-- Keep-alive: harmless, returns no data, callable with the public key.
-- ---------------------------------------------------------------------------
create or replace function public.keep_alive()
returns boolean
language sql stable security definer set search_path = ''
as $$ select true; $$;

revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Track when a job's files were removed, and record it in the history.
-- ---------------------------------------------------------------------------
alter table public.jobs add column files_removed_at timestamptz;
alter table public.jobs add column files_removed_by uuid references public.profiles (id);

alter table public.job_reviews drop constraint job_reviews_action_check;
alter table public.job_reviews add constraint job_reviews_action_check check (action in
  ('submitted', 'review_started', 'returned', 'approved', 'completed', 'reopened', 'files_removed'));

-- ---------------------------------------------------------------------------
-- Storage usage
-- ---------------------------------------------------------------------------
create or replace function public.storage_usage()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'totalBytes', coalesce(sum((o.metadata ->> 'size')::bigint), 0),
      'fileCount', count(*),
      'freeableBytes', coalesce(sum((o.metadata ->> 'size')::bigint) filter (
        where j.status in ('approved', 'completed')
          and o.name ~ '/(photos|submitted|approved)/'), 0),
      'freeableJobs', count(distinct j.id) filter (
        where j.status in ('approved', 'completed')
          and o.name ~ '/(photos|submitted|approved)/')
    )
    from storage.objects o
    left join public.jobs j on j.id = public.path_job_id(o.name)
    where o.bucket_id = 'job-files'
  );
end;
$$;

create or replace function public.job_files_summary(p_job_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'photos', (select count(*) from public.job_attachments where job_id = p_job_id and kind = 'photo'),
    'pdfs', (select count(*) from public.job_attachments where job_id = p_job_id and kind in ('pdf_submitted', 'pdf_approved')),
    'bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0)
              from storage.objects o
              where o.bucket_id = 'job-files'
                and public.path_job_id(o.name) = p_job_id
                and o.name ~ '/(photos|submitted|approved)/')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Free up space. The app deletes the stored files first, then calls this to
-- remove their records. The job details, checks, readings, signatures and
-- site map are kept, as is the full history.
-- ---------------------------------------------------------------------------
create or replace function public.free_job_storage(p_job_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_status public.job_status;
  v_count int;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select status into v_status from public.jobs where id = p_job_id for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_status not in ('approved', 'completed') then
    raise exception 'Only approved or completed jobs can have their files removed' using errcode = 'P0001';
  end if;

  delete from public.job_attachments
   where job_id = p_job_id and kind in ('photo', 'pdf_submitted', 'pdf_approved');
  get diagnostics v_count = row_count;

  update public.jobs set files_removed_at = now(), files_removed_by = auth.uid() where id = p_job_id;
  insert into public.job_reviews (job_id, action, comments, actor)
  values (p_job_id, 'files_removed', v_count || ' file(s) removed from cloud storage', auth.uid());

  return jsonb_build_object('id', p_job_id, 'removed', v_count);
end;
$$;

revoke all on function public.storage_usage(), public.job_files_summary(uuid), public.free_job_storage(uuid) from public, anon;
grant execute on function public.storage_usage(), public.job_files_summary(uuid), public.free_job_storage(uuid) to authenticated;

