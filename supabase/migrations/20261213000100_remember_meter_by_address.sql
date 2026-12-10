-- Remembered site details per job address: address, meter number and client
-- email – the things that don't change between jobs at a site. The client
-- name / order number is no longer remembered (it changes every job).
-- For each, the most recent non-empty value used at that address.
--
-- Safe to run more than once.

drop function if exists public.customer_suggestions();

create function public.customer_suggestions()
returns table (address text, meter_number text, email text, last_used timestamptz)
language sql stable security definer set search_path = ''
as $$
  with j as (
    select lower(regexp_replace(trim(address), '\s+', ' ', 'g')) as k,
           trim(address) as address, trim(meter_number) as meter_number, trim(email) as email, updated_at
    from public.jobs
    where public.is_active_user() and trim(address) <> ''
  )
  select (array_agg(address order by updated_at desc))[1],
         coalesce((array_agg(meter_number order by updated_at desc) filter (where meter_number <> ''))[1], ''),
         coalesce((array_agg(email order by updated_at desc) filter (where email <> ''))[1], ''),
         max(updated_at)
  from j
  group by k
  order by max(updated_at) desc
  limit 1000;
$$;

revoke all on function public.customer_suggestions() from public, anon;
grant execute on function public.customer_suggestions() to authenticated;
