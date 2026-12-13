-- Chess Coach: user activity for the admin account.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run again.

-- 1. One small row per signed-in user per day: how many times they opened the app and attempted puzzles.
--    Nobody can read it through the website; the app can only add to its own row for today.
create table if not exists public.daily_activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null default (now() at time zone 'America/Chicago')::date,
  opens   int  not null default 0,
  puzzles int  not null default 0,
  primary key (user_id, day)
);
alter table public.daily_activity enable row level security;
revoke all on public.daily_activity from anon, authenticated;

create or replace function public.log_activity(kind text, n int default 1)
returns void language sql security definer set search_path = '' as $$
  insert into public.daily_activity (user_id, day, opens, puzzles)
  select auth.uid(), (now() at time zone 'America/Chicago')::date,
         case when kind = 'open' then 1 else 0 end,
         case when kind = 'puzzle' then least(greatest(n, 0), 50) else 0 end
  where auth.uid() is not null and kind in ('open', 'puzzle')
  on conflict (user_id, day) do update
    set opens   = public.daily_activity.opens + excluded.opens,
        puzzles = public.daily_activity.puzzles + excluded.puzzles;
$$;
revoke execute on function public.log_activity(text, int) from public, anon;
grant execute on function public.log_activity(text, int) to authenticated;

-- 1b. When each Chess.com / Lichess username was linked (links made before this existed use the account's sign-up date)
alter table public.sync_state add column if not exists linked_at timestamptz;
update public.sync_state s set linked_at = p.created_at
  from public.profiles p where p.user_id = s.user_id and s.linked_at is null;
alter table public.sync_state alter column linked_at set default now();

-- 1c. People using the app without an account: a random ID for their browser (not a name, email or IP),
--     the public Chess.com / Lichess usernames they analyze, and daily visit and puzzle counts.
create table if not exists public.guest_activity (
  device   uuid not null,
  day      date not null,
  opens    int  not null default 0,
  puzzles  int  not null default 0,
  chesscom text,
  lichess  text,
  primary key (device, day)
);
alter table public.guest_activity enable row level security;
revoke all on public.guest_activity from anon, authenticated;

create or replace function public.log_guest(device uuid, kind text, chesscom text default null, lichess text default null, n int default 1)
returns void language sql security definer set search_path = '' as $$
  insert into public.guest_activity (device, day, opens, puzzles, chesscom, lichess)
  select device, (now() at time zone 'America/Chicago')::date,
         case when kind = 'open' then 1 else 0 end,
         case when kind = 'puzzle' then least(greatest(n, 0), 50) else 0 end,
         case when chesscom ~ '^[A-Za-z0-9_-]{1,40}$' then lower(chesscom) end,
         case when lichess ~ '^[A-Za-z0-9_-]{1,40}$' then lower(lichess) end
  where device is not null and kind in ('open', 'puzzle')
  on conflict (device, day) do update
    set opens    = public.guest_activity.opens + excluded.opens,
        puzzles  = public.guest_activity.puzzles + excluded.puzzles,
        chesscom = coalesce(excluded.chesscom, public.guest_activity.chesscom),
        lichess  = coalesce(excluded.lichess, public.guest_activity.lichess);
$$;
revoke execute on function public.log_guest(uuid, text, text, text, int) from public;
grant execute on function public.log_guest(uuid, text, text, text, int) to anon, authenticated;

-- 2. The admin view: totals, the last 30 days, and a list of users. Returns nothing unless the caller is an admin.
--    Days are counted in US Central time.
--    Days before the activity log existed are filled in from puzzle and analysis timestamps.
create or replace function public.admin_activity()
returns jsonb language sql security definer set search_path = '' as $$
  with me as (select coalesce((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean, false) as ok),
  days as (select generate_series((now() at time zone 'America/Chicago')::date - 29, (now() at time zone 'America/Chicago')::date, interval '1 day')::date as day),
  touches as (
    select user_id, day from public.daily_activity
    union select user_id, (changed_at at time zone 'America/Chicago')::date from public.puzzle_progress
    union select user_id, (updated_at at time zone 'America/Chicago')::date from public.analyses
    union select user_id, (last_seen at time zone 'America/Chicago')::date from public.profiles
  ),
  per_day as (
    select d.day,
      (select count(distinct t.user_id) from touches t where t.day = d.day) as active,
      (select coalesce(sum(a.opens), 0) from public.daily_activity a where a.day = d.day) as opens,
      (select count(*) from public.puzzle_progress p where (p.changed_at at time zone 'America/Chicago')::date = d.day)
        + 0 as puzzles_tried,
      (select coalesce(sum(a.puzzles), 0) from public.daily_activity a where a.day = d.day) as puzzles_logged,
      (select count(*) from auth.users u where (u.created_at at time zone 'America/Chicago')::date = d.day) as signups,
      (select count(distinct g.device) from public.guest_activity g where g.day = d.day) as guests
    from days d
  ),
  people as (
    select u.id, u.email, u.created_at,
      greatest(p.last_seen, u.last_sign_in_at, (select max(changed_at) from public.puzzle_progress q where q.user_id = u.id)) as last_seen,
      p.chesscom, p.lichess,
      (select linked_at from public.sync_state s where s.user_id = u.id and s.platform = 'chesscom') as chesscom_linked,
      (select linked_at from public.sync_state s where s.user_id = u.id and s.platform = 'lichess') as lichess_linked,
      (select count(*) from public.games g where g.user_id = u.id) as games,
      (select count(*) from public.puzzle_progress q where q.user_id = u.id and q.status = 'solved') as solved,
      (select count(*) from public.puzzle_progress q where q.user_id = u.id and q.status = 'missed') as missed,
      (select count(distinct t.day) from touches t where t.user_id = u.id and t.day > (now() at time zone 'America/Chicago')::date - 30) as days_active
    from auth.users u left join public.profiles p on p.user_id = u.id
  )
  select case when not (select ok from me) then null else jsonb_build_object(
    'totals', jsonb_build_object(
      'users',    (select count(*) from auth.users),
      'new7',     (select count(*) from auth.users where created_at > now() - interval '7 days'),
      'new30',    (select count(*) from auth.users where created_at > now() - interval '30 days'),
      'active1',  (select count(distinct user_id) from touches where day = (now() at time zone 'America/Chicago')::date),
      'active7',  (select count(distinct user_id) from touches where day > (now() at time zone 'America/Chicago')::date - 7),
      'active30', (select count(distinct user_id) from touches where day > (now() at time zone 'America/Chicago')::date - 30),
      'games',    (select count(*) from public.games),
      'puzzles7', (select count(*) from public.puzzle_progress where changed_at > now() - interval '7 days'),
      'solved',   (select count(*) from public.puzzle_progress where status = 'solved'),
      'missed',   (select count(*) from public.puzzle_progress where status = 'missed'),
      'feedback', (select count(*) from public.feedback),
      'guests7',  (select count(distinct device) from public.guest_activity where day > (now() at time zone 'America/Chicago')::date - 7),
      'guests30', (select count(distinct device) from public.guest_activity where day > (now() at time zone 'America/Chicago')::date - 30)
    ),
    'daily', (select jsonb_agg(jsonb_build_object('day', day, 'active', active, 'opens', opens,
                'puzzles', greatest(puzzles_tried, puzzles_logged), 'signups', signups, 'guests', guests) order by day) from per_day),
    'users', (select coalesce(jsonb_agg(jsonb_build_object('email', email, 'joined', created_at, 'last_seen', last_seen,
                'chesscom', chesscom, 'lichess', lichess, 'chesscom_linked', chesscom_linked, 'lichess_linked', lichess_linked, 'games', games, 'solved', solved, 'missed', missed,
                'days_active', days_active) order by last_seen desc nulls last), '[]'::jsonb)
              from (select * from people order by last_seen desc nulls last limit 500) x),
    'guests', (select coalesce(jsonb_agg(g order by g->>'last_day' desc), '[]'::jsonb) from (
                select jsonb_build_object('device', left(device::text, 8),
                  'chesscom', (array_remove(array_agg(chesscom order by day desc), null))[1],
                  'lichess',  (array_remove(array_agg(lichess order by day desc), null))[1],
                  'first_day', min(day), 'last_day', max(day), 'days', count(*),
                  'opens', sum(opens), 'puzzles', sum(puzzles)) as g
                from public.guest_activity group by device
                order by max(day) desc limit 500) z)
  ) end;
$$;
revoke execute on function public.admin_activity() from public, anon;
grant execute on function public.admin_activity() to authenticated;
