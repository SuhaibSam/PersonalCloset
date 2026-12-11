-- HangTag: evening reminders at 8 pm in each person's own time zone.
-- Run once in Supabase → SQL Editor. Safe to run again.

-- 1. Each person's time zone (the app saves it when it opens). Private: only you and the server see it.
create table if not exists public.user_prefs (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  tz text,
  updated_at timestamptz not null default now()
);
alter table public.user_prefs enable row level security;
drop policy if exists "user prefs own" on public.user_prefs;
create policy "user prefs own" on public.user_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.user_prefs from anon;
grant select, insert, update on public.user_prefs to authenticated;
grant all on public.user_prefs to service_role;

notify pgrst, 'reload schema';
