-- Maintenance schedule: emergency light testing, common area light checks and
-- RCD testing at each site. A reminder/log system (no pricing), available to
-- every active user (administrators and electricians).
--
--  * maintenance_items  – a site under a category, with how often it's due
--  * maintenance_dates  – each due date for a site; ticked when done
--  * complete_maintenance(date, done_on) – tick a date off and schedule the next
--  * Starts with the entries from the paper logs (only if the tables are empty)
--
-- Safe to run more than once.

create table if not exists public.maintenance_items (
  id               uuid primary key default gen_random_uuid(),
  category         text not null check (category in ('emergency_lights', 'common_lights', 'rcd')),
  name             text not null check (length(trim(name)) > 0),
  notes            text not null default '',
  interval_months  integer check (interval_months is null or interval_months between 1 and 60),
  position         integer not null default 0,
  archived         boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid default auth.uid() references public.profiles (id) on delete set null
);
create index if not exists maintenance_items_category_idx on public.maintenance_items (category, position);

create table if not exists public.maintenance_dates (
  id           uuid primary key default gen_random_uuid(),
  item_id      uuid not null references public.maintenance_items (id) on delete cascade,
  due_date     date not null,
  month_only   boolean not null default false,   -- logged as just a month (e.g. "Nov")
  done_on      date,
  done_by      uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid() references public.profiles (id) on delete set null
);
create index if not exists maintenance_dates_item_idx on public.maintenance_dates (item_id, due_date);
create index if not exists maintenance_dates_due_idx on public.maintenance_dates (due_date) where done_on is null;

create or replace function public.touch_maintenance()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
drop trigger if exists maintenance_items_touch on public.maintenance_items;
create trigger maintenance_items_touch before update on public.maintenance_items
  for each row execute function public.touch_maintenance();
drop trigger if exists maintenance_dates_touch on public.maintenance_dates;
create trigger maintenance_dates_touch before update on public.maintenance_dates
  for each row execute function public.touch_maintenance();

-- Everyone on the team can see and update the schedule.
alter table public.maintenance_items enable row level security;
alter table public.maintenance_dates enable row level security;
revoke all on public.maintenance_items, public.maintenance_dates from anon;
grant select, insert, update, delete on public.maintenance_items, public.maintenance_dates to authenticated;
grant all privileges on public.maintenance_items, public.maintenance_dates to service_role;

drop policy if exists maintenance_items_team on public.maintenance_items;
create policy maintenance_items_team on public.maintenance_items for all to authenticated
  using (public.is_active_user()) with check (public.is_active_user());
drop policy if exists maintenance_dates_team on public.maintenance_dates;
create policy maintenance_dates_team on public.maintenance_dates for all to authenticated
  using (public.is_active_user()) with check (public.is_active_user());

-- Tick a date off. If the site has a repeat interval and nothing later is
-- scheduled yet, the next due date is added automatically.
create or replace function public.complete_maintenance(p_date_id uuid, p_done_on date default null)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  d public.maintenance_dates;
  v_interval int;
  v_next date;
  v_next_id uuid;
begin
  update public.maintenance_dates
     set done_on = coalesce(p_done_on, (now() at time zone 'Australia/Perth')::date), done_by = auth.uid()
   where id = p_date_id
  returning * into d;
  if not found then
    raise exception 'Date not found' using errcode = 'P0002';
  end if;

  select interval_months into v_interval from public.maintenance_items where id = d.item_id;
  if v_interval is not null and not exists (
       select 1 from public.maintenance_dates x
        where x.item_id = d.item_id and x.id <> d.id and x.due_date > d.due_date) then
    v_next := (d.due_date + make_interval(months => v_interval))::date;
    insert into public.maintenance_dates (item_id, due_date, month_only)
    values (d.item_id, v_next, d.month_only)
    returning id into v_next_id;
  end if;
  return jsonb_build_object('id', d.id, 'doneOn', d.done_on, 'nextDue', v_next, 'nextId', v_next_id);
end;
$$;
revoke all on function public.complete_maintenance(uuid, date) from public, anon;
grant execute on function public.complete_maintenance(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Starting data from the paper logs (only when the schedule is empty).
-- A date given as a month (e.g. "Nov") is stored as the 1st, marked month_only.
-- ---------------------------------------------------------------------------
do $$
declare
  v_item uuid;
  r record;
  pos int := 0;
begin
  if exists (select 1 from public.maintenance_items) then
    return;
  end if;

  for r in
    select * from (values
      -- category, name, interval, dates: 'yyyy-mm-dd' (+'m' = month only) and '!' = done
      ('emergency_lights', '43 Ventnor',             6, array['2027-02-08']),
      ('emergency_lights', '907 Canning Hwy',        6, array['2026-11-06!', '2027-04-26']),
      ('emergency_lights', 'CJD Guildford',          6, array['2027-02-08']),
      ('emergency_lights', 'Centrepoint',            6, array['2026-10-07!', '2027-04-07']),
      ('emergency_lights', 'Stirlings',              6, array['2026-12-09!', '2027-06-09']),
      ('emergency_lights', 'Mundaring Med',          6, array['2026-12-03']),
      ('emergency_lights', 'Kenworth',               6, array['2026-09-04!', '2027-03-21']),
      ('emergency_lights', '141 Stirling Hwy',       6, array['2026-09-28!', '2027-03-23']),
      ('emergency_lights', 'TRP',                    6, array['2026-12-09!', '2027-06-09']),
      ('emergency_lights', 'Purdey Place',           6, array['2027-01-15']),
      ('emergency_lights', '26 Clive St',            6, array['2026-12-05!', '2027-06-09']),
      ('emergency_lights', 'House of Hobby',         6, array['2026-12-05!', '2027-06-09']),
      ('emergency_lights', '1377 Albany Hwy',        6, array['2026-10-01!', '2027-04-01']),
      ('emergency_lights', 'Pinetree Gully',         6, array['2027-01-15']),
      ('emergency_lights', 'Clancy Canning Bridge',  6, array['2027-03-04']),
      ('emergency_lights', 'Rimex',                  6, array['2026-09-04!', '2027-03-21']),
      ('emergency_lights', 'AMP Control',            6, array['2026-10-10!', '2027-04-10']),
      ('emergency_lights', 'Clancy City Beach',      6, array['2027-02-01m']),

      ('common_lights', 'Mundaring Med',     2, array['2026-09-01m!', '2026-11-01m!', '2027-01-01m']),
      ('common_lights', '141 Stirling Hwy',  2, array['2026-09-01m!', '2026-11-01m!', '2027-01-01m']),
      ('common_lights', '43 Ventnor',        2, array['2026-09-01m!', '2026-11-01m!', '2027-01-01m']),
      ('common_lights', 'Barrack St Jetty',  2, array['2026-09-01m!', '2026-11-01m!', '2027-01-01m']),
      ('common_lights', 'Centrepoint',       2, array['2026-09-01m!', '2026-11-01m!', '2027-01-01m']),
      ('common_lights', '907 Canning Hwy',   2, array['2026-11-01m!', '2027-01-01m']),
      ('common_lights', 'Cockburn East',     2, array['2026-09-01m!', '2026-11-01m']),

      ('rcd', 'CJD Guildford',          12, array['2027-04-01']),
      ('rcd', 'C-Point Shops',          12, array['2027-04-15']),
      ('rcd', 'Rimex',                   6, array['2026-11-15!', '2027-05-15']),
      ('rcd', 'Stirlings Aus',          12, array['2027-03-16']),
      ('rcd', 'Doolans',                12, array['2027-02-10']),
      ('rcd', 'Kenworth',               12, array['2027-04-08']),
      ('rcd', 'TRP',                    12, array['2027-06-15']),
      ('rcd', 'Amp Control',            12, array['2026-10-18!', '2027-10-18']),
      ('rcd', 'Platinum',               12, array['2027-08-10']),
      ('rcd', 'Clancy Canning Bridge',  12, array['2027-09-03', '2028-09-01m'])
    ) as t(category, name, interval_months, dates)
  loop
    pos := pos + 1;
    insert into public.maintenance_items (category, name, interval_months, position, updated_by)
    values (r.category, r.name, r.interval_months, pos, null)
    returning id into v_item;
    insert into public.maintenance_dates (item_id, due_date, month_only, done_on, updated_by)
    select v_item,
           substr(x, 1, 10)::date,
           position('m' in substr(x, 11)) > 0,
           case when position('!' in x) > 0 then substr(x, 1, 10)::date end,
           null
    from unnest(r.dates) as x;
  end loop;
end $$;
