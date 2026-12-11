-- Chess Weak-Spot Coach: database setup.
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run. Safe to run again.

-- 1. Linked chess accounts for each user
create table if not exists public.profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  chesscom   text,
  lichess    text,
  created_at timestamptz not null default now(),
  last_seen  timestamptz not null default now()
);

-- 2. Download progress per user and site
create table if not exists public.sync_state (
  user_id         uuid not null references auth.users (id) on delete cascade,
  platform        text not null check (platform in ('chesscom', 'lichess')),
  username        text not null,
  newest_at       timestamptz,          -- newest game saved
  backfill_cursor text,                 -- where the history download stopped
  backfill_done   boolean not null default false,
  updated_at      timestamptz not null default now(),
  primary key (user_id, platform)
);

-- 3. One row per game. Full PGN (moves) is kept only for recent games to save space.
create table if not exists public.games (
  user_id      uuid not null references auth.users (id) on delete cascade,
  platform     text not null check (platform in ('chesscom', 'lichess')),
  game_id      text not null,
  started_at   timestamptz,
  ended_at     timestamptz,
  time_class   text,
  time_control text,
  rated        boolean,
  color        text check (color in ('w', 'b')),
  score        real,
  my_rating    int,
  opp_rating   int,
  opp_name     text,
  termination  text,
  opening      text,
  eco          text,
  plies        int,
  pgn          text,
  inserted_at  timestamptz not null default now(),
  primary key (user_id, platform, game_id)
);
alter table public.games add column if not exists inserted_at timestamptz not null default now();
create index if not exists games_user_time on public.games (user_id, ended_at desc);
create index if not exists games_user_inserted on public.games (user_id, inserted_at);

-- 4. Security: every user can only see and change their own rows
alter table public.profiles   enable row level security;
alter table public.sync_state enable row level security;
alter table public.games      enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own sync state" on public.sync_state;
create policy "own sync state" on public.sync_state for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own games" on public.games;
create policy "own games" on public.games for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.profiles, public.sync_state, public.games to authenticated;
revoke all on public.profiles, public.sync_state, public.games from anon;

-- 5. Drop the moves of older games (keeps the newest `keep` games with moves per user)
create or replace function public.prune_pgns(keep int default 300)
returns void language sql security invoker set search_path = '' as $$
  update public.games g set pgn = null
  where g.user_id = (select auth.uid()) and g.pgn is not null
    and (g.platform, g.game_id) not in (
      select platform, game_id from public.games
      where user_id = (select auth.uid()) and pgn is not null
      order by ended_at desc nulls last limit keep);
$$;
grant execute on function public.prune_pgns(int) to authenticated;

-- 6. Let a user delete their own account and all their data
create or replace function public.delete_my_account()
returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 7. Saved engine analysis, shared across a user's devices
create table if not exists public.analyses (
  user_id    uuid not null references auth.users (id) on delete cascade,
  game_key   text not null,          -- the game's web address
  movetime   int  not null,          -- engine time per position (ms): higher = deeper
  evals      text not null,          -- compact engine results, one entry per position
  updated_at timestamptz not null default now(),
  primary key (user_id, game_key)
);
create index if not exists analyses_user_updated on public.analyses (user_id, updated_at);

alter table public.analyses enable row level security;
drop policy if exists "own analyses" on public.analyses;
create policy "own analyses" on public.analyses for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.analyses to authenticated;
revoke all on public.analyses from anon;

-- If two devices analyze the same game, keep the deeper analysis
create or replace function public.keep_deeper_analysis()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.movetime < old.movetime then return old; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists analyses_keep_deeper on public.analyses;
create trigger analyses_keep_deeper before update on public.analyses
  for each row execute function public.keep_deeper_analysis();
