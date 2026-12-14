-- HangTag: delete my account, "Help me choose" polls, and free-plan limit warnings.
-- Run once in Supabase → SQL Editor. Safe to run again.

-- 1. Delete my account: the person's files in Supabase Storage (their own folder, and their
--    feedback screenshots), so the server can remove them. Server only.
create or replace function public.account_files(uid uuid)
returns setof text language sql stable security definer set search_path = public, storage as $$
  select name from storage.objects
   where bucket_id = 'wardrobe'
     and (name like uid::text || '/%' or name like 'feedback/' || uid::text || '/%');
$$;
revoke all on function public.account_files(uuid) from public, anon, authenticated;
grant execute on function public.account_files(uuid) to service_role;

-- 2. Free-plan limits: how big the database and Supabase Storage are. Server only.
create or replace function public.plan_usage()
returns jsonb language sql stable security definer set search_path = public, storage as $$
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', coalesce((select sum((metadata ->> 'size')::bigint) from storage.objects), 0),
    'storage_files', (select count(*) from storage.objects)
  );
$$;
revoke all on function public.plan_usage() from public, anon, authenticated;
grant execute on function public.plan_usage() to service_role;

-- 3. "Help me choose": 2 or 3 outfits, friends vote. Everything goes through the server
--    (/api/polls), which checks who may see and vote; nobody reads these tables directly.
create table if not exists public.polls (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  question text not null check (length(question) between 1 and 140),
  closes_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists polls_owner_idx on public.polls (owner_id, created_at desc);

create table if not exists public.poll_options (
  poll_id uuid not null references public.polls (id) on delete cascade,
  idx smallint not null check (idx between 0 and 2),
  outfit_id uuid references public.outfits (id) on delete set null,
  title text not null default '' check (length(title) <= 80),
  image text,                                   -- a picture of the outfit, made when the poll was
  primary key (poll_id, idx)
);

create table if not exists public.poll_voters (   -- who was asked
  poll_id uuid not null references public.polls (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (poll_id, user_id)
);
create index if not exists poll_voters_user_idx on public.poll_voters (user_id);

create table if not exists public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  voter_id uuid not null references public.profiles (id) on delete cascade,
  idx smallint not null check (idx between 0 and 2),
  note text check (note is null or length(note) <= 140),
  created_at timestamptz not null default now(),
  primary key (poll_id, voter_id)
);

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_voters enable row level security;
alter table public.poll_votes enable row level security;
revoke all on public.polls, public.poll_options, public.poll_voters, public.poll_votes from anon, authenticated;
grant all on public.polls, public.poll_options, public.poll_voters, public.poll_votes to service_role;

notify pgrst, 'reload schema';
