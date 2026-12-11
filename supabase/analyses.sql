-- Chess Weak-Spot Coach: saved engine analysis, shared across a user's devices.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run again.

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
