-- Chess Coach: puzzle progress (solved / missed / when to review), shared across a user's devices.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run again.

create table if not exists public.puzzle_progress (
  user_id    uuid not null references auth.users (id) on delete cascade,
  puzzle_key text not null,                 -- the position + the move played in the game
  status     text not null check (status in ('solved', 'missed')),
  attempts   int  not null default 0,
  streak     int  not null default 0,       -- clean solves in a row since the last miss
  due_at     timestamptz,                   -- when a missed puzzle comes back for review
  changed_at timestamptz not null,          -- when it was last attempted (set by the app)
  primary key (user_id, puzzle_key)
);

alter table public.puzzle_progress enable row level security;
drop policy if exists "own puzzle progress" on public.puzzle_progress;
create policy "own puzzle progress" on public.puzzle_progress for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.puzzle_progress to authenticated;
revoke all on public.puzzle_progress from anon;

-- If two devices disagree, keep the most recent attempt
create or replace function public.keep_newer_puzzle_progress()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.changed_at < old.changed_at then return old; end if;
  return new;
end $$;
drop trigger if exists puzzle_progress_keep_newer on public.puzzle_progress;
create trigger puzzle_progress_keep_newer before update on public.puzzle_progress
  for each row execute function public.keep_newer_puzzle_progress();
