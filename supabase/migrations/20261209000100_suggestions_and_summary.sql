-- Helpers that save typing, and a dashboard summary.
--
--  * customer_suggestions()   – past customers (name, address, email) for the job sheet
--  * material_suggestions()   – materials used before, with their usual supplier
--  * last_material_prices()   – most recent cost each (ex GST) per material (administrators)
--  * dashboard_summary()      – this week / this month at a glance (administrators)
--
-- Safe to run more than once.

create or replace function public.customer_suggestions()
returns table (client_order text, address text, email text, last_used timestamptz)
language sql stable security definer set search_path = ''
as $$
  select distinct on (lower(trim(j.client_order)))
         trim(j.client_order), j.address, j.email, j.updated_at
  from public.jobs j
  where public.is_active_user() and trim(j.client_order) <> ''
  order by lower(trim(j.client_order)), j.updated_at desc
  limit 1000;
$$;

create or replace function public.material_suggestions()
returns table (description text, supplier text, uses bigint)
language sql stable security definer set search_path = ''
as $$
  with m as (
    select trim(description) as description, trim(supplier) as supplier
    from public.job_materials
    where trim(description) <> '' and public.is_active_user()
  ),
  top_supplier as (
    select distinct on (lower(description)) lower(description) as k, supplier
    from (select description, supplier, count(*) as n from m where supplier <> '' group by description, supplier) s
    order by lower(description), n desc
  )
  select min(m.description), coalesce(max(ts.supplier), ''), count(*)
  from m left join top_supplier ts on ts.k = lower(m.description)
  group by lower(m.description)
  order by count(*) desc
  limit 1000;
$$;

create or replace function public.last_material_prices()
returns table (description text, unit_cost_ex_gst numeric, priced_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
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

-- Weeks start on Monday; dates are in Western Australian time.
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
      select j.id, j.created_by, coalesce(j.completed_at, j.approved_at) as at, coalesce(p.total_inc_gst, 0) as total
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

revoke all on function public.customer_suggestions(), public.material_suggestions(),
  public.last_material_prices(), public.dashboard_summary() from public, anon;
grant execute on function public.customer_suggestions(), public.material_suggestions(),
  public.last_material_prices(), public.dashboard_summary() to authenticated;
