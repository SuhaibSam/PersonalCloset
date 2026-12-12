-- HangTag: feedback, error reports, and "last seen" for the admin dashboard.
-- Run once in Supabase → SQL Editor. Safe to run again.

-- 1. Feedback people send from Me → Send feedback. They can read their own (to see your reply);
--    only the server writes, and only the server reads everyone's (for the owner's dashboard).
create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'problem' check (kind in ('problem', 'idea', 'other')),
  message text not null check (length(message) between 1 and 2000),
  page text,
  app text,                        -- app version and device, to help reproduce a problem
  screenshot text,                 -- path of an attached screenshot, if any
  status text not null default 'new' check (status in ('new', 'seen', 'done')),
  reply text check (reply is null or length(reply) <= 2000),
  replied_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists feedback_user_idx on public.feedback (user_id, created_at desc);
alter table public.feedback enable row level security;
drop policy if exists "feedback read own" on public.feedback;
create policy "feedback read own" on public.feedback for select to authenticated using (user_id = auth.uid());
revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;
grant all on public.feedback to service_role;

-- 2. Error reports: what went wrong on someone's phone or in a server job. One row per kind of
--    problem per person; repeats add to the count. Server only.
create table if not exists public.error_reports (
  id bigint generated always as identity primary key,
  fingerprint text not null,
  user_id uuid references public.profiles (id) on delete cascade,  -- null: a server job
  kind text not null check (kind in ('crash', 'error', 'photo', 'server')),
  message text not null,
  detail text,
  page text,
  app text,
  count integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists error_reports_one on public.error_reports (fingerprint, (coalesce(user_id::text, '')));
create index if not exists error_reports_recent on public.error_reports (last_seen desc);
alter table public.error_reports enable row level security; -- no policies: server only
revoke all on public.error_reports from anon, authenticated;
grant all on public.error_reports to service_role;

-- Add a report, or count a repeat (a problem marked fixed that happens again opens again).
create or replace function public.log_error(fp text, uid uuid, k text, msg text, det text, pg text, ap text, n integer default 1)
returns void language sql security definer set search_path = public as $$
  insert into public.error_reports (fingerprint, user_id, kind, message, detail, page, app, count)
  values (left(fp, 200), uid, k, left(msg, 500), left(det, 4000), left(pg, 300), left(ap, 200), greatest(1, least(n, 1000)))
  on conflict (fingerprint, (coalesce(user_id::text, ''))) do update set
    count = public.error_reports.count + excluded.count,
    last_seen = now(),
    message = excluded.message,
    detail = coalesce(excluded.detail, public.error_reports.detail),
    page = coalesce(excluded.page, public.error_reports.page),
    app = coalesce(excluded.app, public.error_reports.app),
    resolved_at = null;
$$;
revoke all on function public.log_error(text, uuid, text, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.log_error(text, uuid, text, text, text, text, text, integer) to service_role;

-- 3. When each person last opened HangTag, and on what (for the dashboard).
--    (user_prefs comes from local_time.sql; made here too in case that wasn't run.)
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
alter table public.user_prefs add column if not exists last_seen timestamptz;
alter table public.user_prefs add column if not exists app text;

notify pgrst, 'reload schema';
