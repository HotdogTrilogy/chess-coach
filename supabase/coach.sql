-- Chess Coach: who can use the AI coach, and how much per day.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run again.
-- Only the coach function (server side) reads these tables; the website can't.

create table if not exists public.coach_access (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  daily_limit int  not null default 30
);
create table if not exists public.coach_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  count   int  not null default 0,
  primary key (user_id, day)
);
alter table public.coach_access enable row level security;
alter table public.coach_usage enable row level security;
revoke all on public.coach_access, public.coach_usage from anon, authenticated;
grant select, insert, update, delete on public.coach_access, public.coach_usage to service_role;

-- Adds one to today's count and returns the new total
create or replace function public.coach_bump(uid uuid)
returns int language sql security definer set search_path = '' as $$
  insert into public.coach_usage (user_id, day, count) values (uid, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set count = public.coach_usage.count + 1
  returning count;
$$;
revoke execute on function public.coach_bump(uuid) from public, anon, authenticated;
grant execute on function public.coach_bump(uuid) to service_role;
