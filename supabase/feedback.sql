-- Chess Coach: notes sent with the "Send feedback" button, and an inbox only admin accounts can read.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run again.

-- 1. Where notes are kept. Anyone using the site can send one; nobody can read them through the website.
create table if not exists public.feedback (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users (id) on delete set null,
  message    text not null check (char_length(message) between 1 and 2000),
  page       text check (char_length(page) <= 100),
  contact    text check (char_length(contact) <= 200),   -- optional email to reply to (guests)
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
drop policy if exists "send feedback" on public.feedback;
create policy "send feedback" on public.feedback for insert to anon, authenticated
  with check (user_id is null or user_id = (select auth.uid()));
grant insert on public.feedback to anon, authenticated;
revoke select, update, delete on public.feedback from anon, authenticated;

-- 2. The inbox: returns notes only to accounts marked admin (app_metadata, which users can't change themselves)
create or replace function public.admin_feedback()
returns table (id bigint, created_at timestamptz, who text, page text, message text)
language sql security definer set search_path = '' as $$
  select f.id, f.created_at, coalesce(u.email, f.contact), f.page, f.message
  from public.feedback f left join auth.users u on u.id = f.user_id
  where coalesce((auth.jwt() -> 'app_metadata' ->> 'admin')::boolean, false)
  order by f.created_at desc
  limit 500;
$$;
revoke execute on function public.admin_feedback() from public, anon;
grant execute on function public.admin_feedback() to authenticated;
