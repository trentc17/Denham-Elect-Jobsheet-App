-- Remember customers by job address (order numbers change; addresses don't).
-- One suggestion per address, with the client name and email used most
-- recently at that address.
--
-- Safe to run more than once.

create or replace function public.customer_suggestions()
returns table (client_order text, address text, email text, last_used timestamptz)
language sql stable security definer set search_path = ''
as $$
  select distinct on (lower(regexp_replace(trim(j.address), '\s+', ' ', 'g')))
         trim(j.client_order), trim(j.address), j.email, j.updated_at
  from public.jobs j
  where public.is_active_user() and trim(j.address) <> ''
  order by lower(regexp_replace(trim(j.address), '\s+', ' ', 'g')), j.updated_at desc
  limit 1000;
$$;
