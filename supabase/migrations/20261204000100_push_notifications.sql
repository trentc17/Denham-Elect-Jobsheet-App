-- Phone notifications (Web Push) for administrators.
--
-- When an electrician submits (or resubmits) a job sheet, the push-notify
-- edge function sends a notification to every device an active
-- administrator has turned notifications on for.
--
-- Safe to run more than once.

-- Each device that has notifications turned on.
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;
grant all privileges on public.push_subscriptions to service_role;

-- People manage only their own devices.
drop policy if exists push_subscriptions_select on public.push_subscriptions;
drop policy if exists push_subscriptions_insert on public.push_subscriptions;
drop policy if exists push_subscriptions_delete on public.push_subscriptions;
create policy push_subscriptions_select on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());
create policy push_subscriptions_insert on public.push_subscriptions for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_user());
create policy push_subscriptions_delete on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

-- The app's notification signing keys (VAPID). Created automatically by the
-- push-notify function the first time it runs; only the server can read them.
create table if not exists public.push_vapid (
  id           boolean primary key default true check (id),
  public_key   text not null,
  private_jwk  jsonb not null,
  created_at   timestamptz not null default now()
);
alter table public.push_vapid enable row level security;
revoke all on public.push_vapid from anon, authenticated;
grant all privileges on public.push_vapid to service_role;
