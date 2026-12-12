-- Chess Coach: check off feedback notes, and count the open ones for the inbox badge.
-- Run after feedback.sql. Paste into Supabase → SQL Editor → New query → Run. Safe to run again.

-- 1. When a note was checked off (empty = still open)
alter table public.feedback add column if not exists done_at timestamptz;

-- 2. The inbox now also says whether each note is done (admin accounts only)
drop function if exists public.admin_feedback();
create function public.admin_feedback()
returns table (id bigint, created_at timestamptz, who text, page text, message text, done boolean)
language sql security definer set search_path = '' as $$
  select f.id, f.created_at, coalesce(u.email, f.contact), f.page, f.message, f.done_at is not null
  from public.feedback f left join auth.users u on u.id = f.user_id
  where coalesce((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean, false)
  order by f.created_at desc
  limit 500;
$$;
revoke execute on function public.admin_feedback() from public, anon;
grant execute on function public.admin_feedback() to authenticated;

-- 3. Check a note off (or back on)
create or replace function public.admin_feedback_done(fid bigint, is_done boolean)
returns void
language sql security definer set search_path = '' as $$
  update public.feedback set done_at = case when is_done then now() else null end
  where id = fid and coalesce((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean, false);
$$;
revoke execute on function public.admin_feedback_done(bigint, boolean) from public, anon;
grant execute on function public.admin_feedback_done(bigint, boolean) to authenticated;

-- 4. How many notes are still open (the number on the badge); 0 for everyone else
create or replace function public.admin_feedback_open()
returns integer
language sql security definer set search_path = '' as $$
  select case when coalesce((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean, false)
    then (select count(*)::int from public.feedback where done_at is null) else 0 end;
$$;
revoke execute on function public.admin_feedback_open() from public, anon;
grant execute on function public.admin_feedback_open() to authenticated;
