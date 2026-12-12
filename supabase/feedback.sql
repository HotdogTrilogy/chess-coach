-- Chess Coach: notes sent with the "Send feedback" button.
-- Paste into Supabase → SQL Editor → New query → Run. Safe to run again.
-- Anyone using the site can send a note; nobody can read notes through the website (only you, in Supabase).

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
