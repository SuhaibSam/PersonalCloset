-- Hangtag database schema
-- Run this once in Supabase: SQL Editor → New query → paste → Run.
-- It is safe to re-run on an empty project.

create extension if not exists "pgcrypto";

-- ───────────────────────── Tables ─────────────────────────

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null default '',
  share_with_friends boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null default '',
  category text not null default 'other',
  color text,
  color_hex text,
  seasons text[] not null default '{}',
  tags text[] not null default '{}',
  notes text not null default '',
  image_path text not null,          -- cleaned cut-out (transparent background)
  original_path text,                -- the original photo, if kept
  studio_path text,                  -- optional AI "studio look" cut-out
  use_studio boolean not null default false,
  is_private boolean not null default false, -- hidden from everyone but the owner
  favorite boolean not null default false,
  wear_count integer not null default 0,
  last_worn date,
  created_at timestamptz not null default now()
);
create index if not exists items_owner_idx on public.items (owner_id, created_at desc);

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester_id <> addressee_id)
);
create unique index if not exists friendships_pair_idx on public.friendships
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create table if not exists public.partnerships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester_id <> addressee_id)
);
create unique index if not exists partnerships_pair_idx on public.partnerships
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create table if not exists public.outfits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,   -- who will wear it
  created_by uuid not null references public.profiles (id) on delete cascade, -- who put it together
  title text not null default '',
  occasion text not null default '',
  note text not null default '',
  planned_for date,
  status text not null default 'saved'
    check (status in ('saved', 'suggested', 'accepted', 'declined')),
  reply text not null default '',
  layout jsonb not null default '[]'::jsonb, -- [{item_id, x, y, w, z}] in % of the board
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists outfits_owner_idx on public.outfits (owner_id, created_at desc);
create index if not exists outfits_creator_idx on public.outfits (created_by, created_at desc);

-- ───────────────────────── Helper functions ─────────────────────────

create or replace function public.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships
    where status = 'accepted'
      and ((requester_id = a and addressee_id = b) or (requester_id = b and addressee_id = a))
  );
$$;

create or replace function public.are_partners(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from partnerships
    where status = 'accepted'
      and ((requester_id = a and addressee_id = b) or (requester_id = b and addressee_id = a))
  );
$$;

-- Can `viewer` see `owner`'s (non-private) clothes?
create or replace function public.can_view_closet(viewer uuid, owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select viewer = owner
      or public.are_partners(viewer, owner)
      or (public.are_friends(viewer, owner)
          and coalesce((select share_with_friends from profiles where id = owner), false));
$$;

create or replace function public.username_available(name text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from profiles where username = lower(name));
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- Mark clothes as worn today (only your own items are updated).
create or replace function public.mark_worn(item_ids uuid[])
returns void language sql security invoker set search_path = public as $$
  update items
     set wear_count = wear_count + 1, last_worn = current_date
   where id = any(item_ids) and owner_id = auth.uid();
$$;
grant execute on function public.mark_worn(uuid[]) to authenticated;

-- Create a profile automatically when someone signs up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    coalesce(nullif(lower(new.raw_user_meta_data ->> 'username'), ''),
             'user_' || substr(replace(new.id::text, '-', ''), 1, 8)),
    coalesce(new.raw_user_meta_data ->> 'display_name', '')
  );
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Each person can have only one linked partner.
create or replace function public.check_single_partner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from partnerships p
    where p.id <> new.id and p.status = 'accepted'
      and (p.requester_id in (new.requester_id, new.addressee_id)
        or p.addressee_id in (new.requester_id, new.addressee_id))
  ) then
    raise exception 'One of you is already linked with a partner.';
  end if;
  return new;
end;
$$;
drop trigger if exists partnerships_single on public.partnerships;
create trigger partnerships_single
  before insert or update on public.partnerships
  for each row execute function public.check_single_partner();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists outfits_touch on public.outfits;
create trigger outfits_touch before update on public.outfits
  for each row execute function public.touch_updated_at();

-- ───────────────────────── Row level security ─────────────────────────

alter table public.profiles     enable row level security;
alter table public.items        enable row level security;
alter table public.friendships  enable row level security;
alter table public.partnerships enable row level security;
alter table public.outfits      enable row level security;

-- Profiles: any signed-in user can look people up by username; you edit only yours.
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated using (true);
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Items
drop policy if exists "items read" on public.items;
create policy "items read" on public.items for select to authenticated using (
  owner_id = auth.uid()
  or (not is_private and public.can_view_closet(auth.uid(), owner_id))
);
drop policy if exists "items insert own" on public.items;
create policy "items insert own" on public.items for insert to authenticated
  with check (owner_id = auth.uid());
drop policy if exists "items update own" on public.items;
create policy "items update own" on public.items for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "items delete own" on public.items;
create policy "items delete own" on public.items for delete to authenticated
  using (owner_id = auth.uid());

-- Friendships
drop policy if exists "friendships read" on public.friendships;
create policy "friendships read" on public.friendships for select to authenticated
  using (auth.uid() in (requester_id, addressee_id));
drop policy if exists "friendships request" on public.friendships;
create policy "friendships request" on public.friendships for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending');
drop policy if exists "friendships accept" on public.friendships;
create policy "friendships accept" on public.friendships for update to authenticated
  using (addressee_id = auth.uid()) with check (addressee_id = auth.uid());
drop policy if exists "friendships remove" on public.friendships;
create policy "friendships remove" on public.friendships for delete to authenticated
  using (auth.uid() in (requester_id, addressee_id));

-- Partnerships
drop policy if exists "partnerships read" on public.partnerships;
create policy "partnerships read" on public.partnerships for select to authenticated
  using (auth.uid() in (requester_id, addressee_id));
drop policy if exists "partnerships request" on public.partnerships;
create policy "partnerships request" on public.partnerships for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending');
drop policy if exists "partnerships accept" on public.partnerships;
create policy "partnerships accept" on public.partnerships for update to authenticated
  using (addressee_id = auth.uid()) with check (addressee_id = auth.uid());
drop policy if exists "partnerships remove" on public.partnerships;
create policy "partnerships remove" on public.partnerships for delete to authenticated
  using (auth.uid() in (requester_id, addressee_id));

-- Outfits: the wearer and the person who made it can see and edit it.
-- You can make outfits for yourself, or for your linked partner.
drop policy if exists "outfits read" on public.outfits;
create policy "outfits read" on public.outfits for select to authenticated
  using (auth.uid() in (owner_id, created_by));
drop policy if exists "outfits create" on public.outfits;
create policy "outfits create" on public.outfits for insert to authenticated
  with check (
    created_by = auth.uid()
    and (owner_id = auth.uid() or public.are_partners(auth.uid(), owner_id))
  );
drop policy if exists "outfits update" on public.outfits;
create policy "outfits update" on public.outfits for update to authenticated
  using (auth.uid() in (owner_id, created_by));
drop policy if exists "outfits delete" on public.outfits;
create policy "outfits delete" on public.outfits for delete to authenticated
  using (auth.uid() in (owner_id, created_by));

-- ───────────────────────── API access (grants) ─────────────────────────
-- New Supabase projects no longer expose tables/functions to the app
-- automatically, so grant exactly what the app needs. Row level security
-- above still decides which rows each person can see.

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.items, public.friendships, public.partnerships, public.outfits
  to authenticated;
grant execute on function public.are_friends(uuid, uuid)       to authenticated;
grant execute on function public.are_partners(uuid, uuid)      to authenticated;
grant execute on function public.can_view_closet(uuid, uuid)   to authenticated;
grant execute on function public.username_available(text)      to anon, authenticated;
grant execute on function public.mark_worn(uuid[])             to authenticated;

-- ───────────────────────── Photo storage ─────────────────────────
-- Private bucket. Files live under "<user id>/...". Friends/partner can read
-- photos of people whose closet they are allowed to see.

insert into storage.buckets (id, name, public)
values ('wardrobe', 'wardrobe', false)
on conflict (id) do nothing;

drop policy if exists "wardrobe read" on storage.objects;
create policy "wardrobe read" on storage.objects for select to authenticated using (
  bucket_id = 'wardrobe'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.can_view_closet(auth.uid(), ((storage.foldername(name))[1])::uuid)
  )
);
drop policy if exists "wardrobe upload own" on storage.objects;
create policy "wardrobe upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'wardrobe' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "wardrobe update own" on storage.objects;
create policy "wardrobe update own" on storage.objects for update to authenticated
  using (bucket_id = 'wardrobe' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "wardrobe delete own" on storage.objects;
create policy "wardrobe delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'wardrobe' and (storage.foldername(name))[1] = auth.uid()::text);

-- Make the API pick up the new tables and functions right away.
notify pgrst, 'reload schema';

-- ───────────────────────── AI usage (spending limit) ─────────────────────────
-- Written only by the server (service role key); nobody can read or change it from the app.
create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null,
  kind text not null,
  cost_usd numeric(10, 5) not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_month_idx on public.ai_usage (created_at);
alter table public.ai_usage enable row level security;
grant select, insert on public.ai_usage to service_role;
grant usage on sequence public.ai_usage_id_seq to service_role;
notify pgrst, 'reload schema';

-- ───────────────────────── Smarter item details ─────────────────────────
alter table public.items add column if not exists brand text;
alter table public.items add column if not exists size text;
alter table public.items add column if not exists material text;
alter table public.items add column if not exists pattern text;
alter table public.items add column if not exists formality text;
alter table public.items add column if not exists care text;
alter table public.items add column if not exists ai_description text;
create index if not exists items_brand_idx on public.items (owner_id, brand);
notify pgrst, 'reload schema';

-- ───────────────────────── Sign in with Google ─────────────────────────
-- Google sign-ups don't choose a username, so we suggest one from their email
-- and ask them to confirm it once in the app.
alter table public.profiles add column if not exists username_confirmed boolean not null default true;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  chosen text := nullif(lower(meta ->> 'username'), '');
  base text;
  candidate text;
  n int := 0;
begin
  base := coalesce(chosen, regexp_replace(lower(split_part(coalesce(new.email, ''), '@', 1)), '[^a-z0-9_]', '', 'g'));
  if base is null or length(base) < 3 then
    base := 'user_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  base := left(base, 20);
  candidate := base;
  while exists (select 1 from public.profiles where username = candidate) loop
    n := n + 1;
    candidate := base || n::text;
  end loop;

  insert into public.profiles (id, username, display_name, username_confirmed)
  values (
    new.id,
    candidate,
    coalesce(nullif(meta ->> 'display_name', ''), meta ->> 'full_name', meta ->> 'name', ''),
    chosen is not null and candidate = chosen
  );
  return new;
end;
$$;
notify pgrst, 'reload schema';

-- ───────────────────────── Back side of an item ─────────────────────────
alter table public.items add column if not exists back_path text;          -- cut-out of the back
alter table public.items add column if not exists back_original_path text; -- original photo of the back
notify pgrst, 'reload schema';

-- ───────────────────────── Avatar add-on (optional) ─────────────────────────
-- To remove the add-on later:  alter table public.profiles drop column if exists avatar;
--                              alter table public.outfits drop column if exists avatar;
--                              alter table public.items drop column if exists facing;
alter table public.profiles add column if not exists avatar jsonb; -- {gender, skin, hair, build}
alter table public.outfits add column if not exists avatar jsonb;  -- {tucked}
alter table public.items add column if not exists facing text;     -- shoes: which way the toes point (left/right/front)
notify pgrst, 'reload schema';

-- ═════════════════════════════════════════════════════════════════════════════
-- Security fixes + invite-only joining (December 2026). Safe to run more than once.
-- ═════════════════════════════════════════════════════════════════════════════

-- Requests: only their status can be changed, never who they're between
revoke update on public.friendships, public.partnerships from authenticated;
grant update (status) on public.friendships, public.partnerships to authenticated;

-- Outfits: who wears it and who made it are fixed once it's created
revoke update on public.outfits from authenticated;
grant update (title, occasion, note, planned_for, status, reply, layout, avatar)
  on public.outfits to authenticated;

-- Members: people only get in with an invite. Everyone who's already here is let in.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name = 'approved') then
    alter table public.profiles add column approved boolean not null default false;
    update public.profiles set approved = true;
  end if;
end $$;

-- People can edit their own profile, but can't let themselves in
revoke update on public.profiles from authenticated;
grant update (username, display_name, share_with_friends, username_confirmed, avatar)
  on public.profiles to authenticated;

create or replace function public.is_approved(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select approved from profiles where id = uid), false);
$$;
grant execute on function public.is_approved(uuid) to authenticated;

-- Invites: single-use codes, valid for 14 days
create table if not exists public.invites (
  code text primary key default upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 8)),
  created_by uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz
);
alter table public.invites enable row level security;
drop policy if exists "invites read own" on public.invites;
create policy "invites read own" on public.invites for select to authenticated
  using (created_by = auth.uid());
drop policy if exists "invites create" on public.invites;
create policy "invites create" on public.invites for insert to authenticated
  with check (created_by = auth.uid() and public.is_approved(auth.uid()));
drop policy if exists "invites delete own" on public.invites;
create policy "invites delete own" on public.invites for delete to authenticated
  using (created_by = auth.uid() and used_by is null);
grant select, delete on public.invites to authenticated;
grant insert (created_by) on public.invites to authenticated;

-- Who an invite is from (shown on the join page, before signing in)
create or replace function public.invite_info(invite text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(p.display_name, ''), p.username)
  from invites i join profiles p on p.id = i.created_by
  where i.code = upper(trim(invite)) and i.used_by is null and i.expires_at > now();
$$;
grant execute on function public.invite_info(text) to anon, authenticated;

-- Use an invite: lets you in and makes you friends with whoever invited you
create or replace function public.redeem_invite(invite text)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  inv invites;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if (select approved from profiles where id = me) then return 'already'; end if;
  select * into inv from invites
   where code = upper(trim(invite)) and used_by is null and expires_at > now()
   for update;
  if not found then raise exception 'That invite code isn''t valid, or it has already been used.'; end if;
  update invites set used_by = me, used_at = now() where code = inv.code;
  update profiles set approved = true where id = me;
  insert into friendships (requester_id, addressee_id, status)
  values (inv.created_by, me, 'accepted')
  on conflict ((least(requester_id, addressee_id)), (greatest(requester_id, addressee_id)))
  do update set status = 'accepted';
  return (select coalesce(nullif(display_name, ''), username) from profiles where id = inv.created_by);
end;
$$;
grant execute on function public.redeem_invite(text) to authenticated;

-- Only members can add clothes, upload photos, send requests and make outfits
drop policy if exists "items insert own" on public.items;
create policy "items insert own" on public.items for insert to authenticated
  with check (owner_id = auth.uid() and public.is_approved(auth.uid()));
drop policy if exists "wardrobe upload own" on storage.objects;
create policy "wardrobe upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'wardrobe' and (storage.foldername(name))[1] = auth.uid()::text
              and public.is_approved(auth.uid()));
drop policy if exists "friendships request" on public.friendships;
create policy "friendships request" on public.friendships for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending' and public.is_approved(auth.uid()));
drop policy if exists "partnerships request" on public.partnerships;
create policy "partnerships request" on public.partnerships for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending' and public.is_approved(auth.uid()));
drop policy if exists "outfits create" on public.outfits;
create policy "outfits create" on public.outfits for insert to authenticated
  with check (
    created_by = auth.uid() and public.is_approved(auth.uid())
    and (owner_id = auth.uid() or public.are_partners(auth.uid(), owner_id))
  );

notify pgrst, 'reload schema';

-- Only the site owner can invite people (December 2026). Safe to run more than once.
alter table public.profiles add column if not exists can_invite boolean not null default false;
update public.profiles set can_invite = true
 where id in (select id from auth.users where lower(email) = 'suhaib3146@gmail.com');

drop policy if exists "invites create" on public.invites;
create policy "invites create" on public.invites for insert to authenticated
  with check (created_by = auth.uid()
              and coalesce((select can_invite from public.profiles where id = auth.uid()), false));

-- unused invites made by anyone else stop working
delete from public.invites
 where used_by is null
   and created_by not in (select id from public.profiles where can_invite);

notify pgrst, 'reload schema';

-- Body measurements (December 2026). Optional, private. Safe to run more than once.
-- The numbers are only ever readable by their owner. The mannequin shape worked out
-- from them (proportions, no measurements) is also readable by a partner, so outfits
-- they make for you use your shape.
create table if not exists public.body_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  units text not null default 'cm' check (units in ('cm', 'in')),
  measurements jsonb not null default '{}'::jsonb, -- always stored in cm
  shape jsonb, -- proportions for the mannequin + a short build description for the AI
  updated_at timestamptz not null default now()
);
alter table public.body_profiles enable row level security;
drop policy if exists "body own" on public.body_profiles;
create policy "body own" on public.body_profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.body_profiles to authenticated;

create or replace function public.body_shape(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select shape from body_profiles
   where user_id = uid and (uid = auth.uid() or public.are_partners(auth.uid(), uid));
$$;
grant execute on function public.body_shape(uuid) to authenticated;

notify pgrst, 'reload schema';

-- Fabric studio designs (December 2026). Private to their owner. Safe to run more than once.
create table if not exists public.designs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default '',
  garment text not null default '',
  category text not null default 'other',
  notes text not null default '',
  material text not null default '',
  fabric jsonb not null default '{}'::jsonb, -- what the AI read from the fabric
  fabric_path text,                          -- the fabric photo
  detail_path text,                          -- optional close-up of embroidery / border
  image_path text not null,                  -- the designed piece (cut-out)
  status text not null default 'idea' check (status in ('idea', 'tailor', 'made')),
  item_id uuid references public.items (id) on delete set null, -- once it's made
  created_at timestamptz not null default now()
);
create index if not exists designs_owner on public.designs (owner_id, created_at desc);
alter table public.designs enable row level security;
drop policy if exists "designs own" on public.designs;
create policy "designs own" on public.designs for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.is_approved(auth.uid()));
grant select, insert, update, delete on public.designs to authenticated;

notify pgrst, 'reload schema';

-- "I wore this": count each piece at most once a day, and allow undo (December 2026). Safe to run more than once.
alter table public.items add column if not exists prev_worn date; -- last_worn before the latest wear, for undo

drop function if exists public.mark_worn(uuid[]);
create or replace function public.mark_worn(item_ids uuid[], day date default current_date)
returns void language sql security invoker set search_path = public as $$
  update items
     set prev_worn = last_worn, last_worn = day, wear_count = wear_count + 1
   where id = any(item_ids) and owner_id = auth.uid()
     and last_worn is distinct from day;  -- already counted today: no change
$$;
grant execute on function public.mark_worn(uuid[], date) to authenticated;

create or replace function public.unmark_worn(item_ids uuid[], day date default current_date)
returns void language sql security invoker set search_path = public as $$
  update items
     set wear_count = greatest(wear_count - 1, 0), last_worn = prev_worn, prev_worn = null
   where id = any(item_ids) and owner_id = auth.uid() and last_worn = day;
$$;
grant execute on function public.unmark_worn(uuid[], date) to authenticated;

notify pgrst, 'reload schema';

-- ── Hijab reference points (avatar add-on) ─────────────────────────────────────
-- Shoulders and chin on a hijab's picture, found once by AI, so it sits exactly on the
-- mannequin's shoulders. Cleared automatically in the app when the picture changes.
alter table public.items add column if not exists fit jsonb;
-- ── Notifications (push to the Android app) ───────────────────────────────────
-- Each phone's notification address (from Firebase), and which notifications were already
-- sent (so the same request never notifies twice). Only the server reads these.
create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security; -- no policies: only through the functions below

create table if not exists public.push_sent (
  key text primary key,
  sent_at timestamptz not null default now()
);
alter table public.push_sent enable row level security; -- server only

-- The app calls this after the phone says where to send notifications. A phone that's
-- signed in to another account now gets that account's notifications instead.
create or replace function public.register_push(tok text, plat text default 'android')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if tok is null or length(tok) < 20 or length(tok) > 4096 then raise exception 'bad token'; end if;
  insert into push_tokens (token, user_id, platform, updated_at)
  values (tok, auth.uid(), left(coalesce(plat, 'android'), 20), now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;

-- Signing out: stop this phone getting that account's notifications.
create or replace function public.unregister_push(tok text)
returns void language sql security definer set search_path = public as $$
  delete from push_tokens where token = tok and user_id = auth.uid();
$$;

revoke all on function public.register_push(text, text) from public, anon;
revoke all on function public.unregister_push(text) from public, anon;
grant execute on function public.register_push(text, text) to authenticated;
grant execute on function public.unregister_push(text) to authenticated;

-- ── Outfit ideas from friends ─────────────────────────────────────────────────
-- Friends can send you outfit ideas made from your shared clothes. Your partner still does
-- more (plans outfits for a day, sees your measurements). Switch it off in Me.

-- Your choice: let friends send you outfit ideas (on unless you turn it off)
alter table public.profiles add column if not exists friend_ideas boolean not null default true;
revoke update on public.profiles from authenticated;
grant update (username, display_name, share_with_friends, username_confirmed, avatar, friend_ideas)
  on public.profiles to authenticated;

-- A new kind of outfit: an idea from a friend
alter table public.outfits drop constraint if exists outfits_status_check;
alter table public.outfits add constraint outfits_status_check
  check (status in ('saved', 'suggested', 'accepted', 'declined', 'idea'));

-- Can `viewer` send `owner` an outfit idea? Friends, who share their closet and take ideas.
create or replace function public.can_suggest_to(viewer uuid, owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select viewer <> owner
     and public.is_approved(viewer)
     and public.are_friends(viewer, owner)
     and coalesce((select share_with_friends and friend_ideas from profiles where id = owner), false);
$$;
revoke all on function public.can_suggest_to(uuid, uuid) from public, anon;
grant execute on function public.can_suggest_to(uuid, uuid) to authenticated;

drop policy if exists "outfits create" on public.outfits;
create policy "outfits create" on public.outfits for insert to authenticated
  with check (
    created_by = auth.uid() and public.is_approved(auth.uid())
    and (
      owner_id = auth.uid()
      or public.are_partners(auth.uid(), owner_id)
      or (status = 'idea' and planned_for is null and public.can_suggest_to(auth.uid(), owner_id))
    )
  );

-- Rules for outfits made for someone else:
--  * only the person who'll wear it can accept or pass on it (not the one who made it)
--  * a friend's idea has no date, and only uses the wearer's own shared clothes
create or replace function public.outfits_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  partners boolean := public.are_partners(new.created_by, new.owner_id);
begin
  if new.created_by = new.owner_id then return new; end if;

  if me is not null and me = new.created_by and me <> new.owner_id then
    if tg_op = 'UPDATE' and new.status is distinct from old.status
       and new.status not in ('suggested', 'idea') then
      raise exception 'Only % can accept or pass on this outfit.', 'the person it''s for';
    end if;
    if not partners then
      if new.status <> 'idea' then raise exception 'Friends can only send outfit ideas.'; end if;
      new.planned_for := null;
    end if;
  end if;

  if not partners and new.status = 'idea' and exists (
    select 1 from jsonb_array_elements(coalesce(new.layout, '[]'::jsonb)) e
    where not exists (
      select 1 from items i
      where i.id::text = e ->> 'item_id' and i.owner_id = new.owner_id and not i.is_private
    )
  ) then
    raise exception 'An outfit idea can only use their own shared clothes.';
  end if;
  return new;
end $$;
drop trigger if exists outfits_guard on public.outfits;
create trigger outfits_guard before insert or update on public.outfits
  for each row execute function public.outfits_guard();

notify pgrst, 'reload schema';

-- ── Security fixes (December 2026) ────────────────────────────────────────────
-- Photos: friends and your partner could read EVERY file in your storage folder (including
-- photos of "Only me" pieces, design pictures and fabric photos) by listing it directly.
-- Now they can only open the photos of pieces they're allowed to see.

create or replace function public.can_read_photo(viewer uuid, path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from items i
    where i.owner_id::text = split_part(path, '/', 1)
      and not i.is_private
      and path in (i.image_path, i.original_path, i.studio_path, i.back_path, i.back_original_path)
      and public.can_view_closet(viewer, i.owner_id)
  );
$$;
revoke all on function public.can_read_photo(uuid, text) from public, anon;
grant execute on function public.can_read_photo(uuid, text) to authenticated;

drop policy if exists "wardrobe read" on storage.objects;
create policy "wardrobe read" on storage.objects for select to authenticated using (
  bucket_id = 'wardrobe'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.can_read_photo(auth.uid(), name)
  )
);

notify pgrst, 'reload schema';

-- ── AI allowance per person (December 2026) ───────────────────────────────────
-- The site owner (the person who can invite) sets how much of the monthly AI budget each
-- person may use: a default for everyone, and per person an amount or "no limit".
-- Only the owner can see or change these; the server reads them with its own key.

create table if not exists public.ai_limits (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  limit_usd numeric(10, 4),            -- their own monthly amount (null with unlimited = no limit)
  unlimited boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.ai_limits enable row level security; -- no policies: only through the functions below

create table if not exists public.ai_settings (
  id boolean primary key default true check (id),  -- a single row
  default_limit_usd numeric(10, 4)                  -- everyone without their own setting (null = no limit)
);
insert into public.ai_settings (id) values (true) on conflict (id) do nothing;
alter table public.ai_settings enable row level security;

create or replace function public.is_site_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select can_invite from profiles where id = auth.uid()), false);
$$;

-- Everyone (members), what they've used this month and their allowance. Owner only.
create or replace function public.ai_admin_overview()
returns table (user_id uuid, name text, username text, spent_usd numeric, limit_usd numeric, unlimited boolean, is_owner boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_site_owner() then raise exception 'Only the site owner can see this.'; end if;
  return query
    select p.id, coalesce(nullif(p.display_name, ''), p.username), p.username,
           coalesce((select sum(u.cost_usd) from ai_usage u
                     where u.user_id = p.id
                       and u.created_at >= (date_trunc('month', now() at time zone 'utc') at time zone 'utc')), 0)::numeric,
           l.limit_usd, coalesce(l.unlimited, false), p.can_invite
      from profiles p
      left join ai_limits l on l.user_id = p.id
     where p.approved
     order by p.can_invite desc, 4 desc, 2;
end $$;

-- Set one person's allowance: an amount, "no limit" (unlimited), or back to the default (both empty).
create or replace function public.set_ai_limit(uid uuid, lim numeric, unl boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_site_owner() then raise exception 'Only the site owner can change allowances.'; end if;
  if lim is not null and (lim < 0 or lim > 10000) then raise exception 'That amount is out of range.'; end if;
  if lim is null and not coalesce(unl, false) then
    delete from ai_limits where user_id = uid;
  else
    insert into ai_limits (user_id, limit_usd, unlimited, updated_at)
    values (uid, case when coalesce(unl, false) then null else lim end, coalesce(unl, false), now())
    on conflict (user_id) do update set limit_usd = excluded.limit_usd, unlimited = excluded.unlimited, updated_at = now();
  end if;
end $$;

create or replace function public.ai_default_limit()
returns numeric language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_site_owner() then raise exception 'Only the site owner can see this.'; end if;
  return (select default_limit_usd from ai_settings where id);
end $$;

create or replace function public.set_ai_default(lim numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_site_owner() then raise exception 'Only the site owner can change allowances.'; end if;
  if lim is not null and (lim < 0 or lim > 10000) then raise exception 'That amount is out of range.'; end if;
  update ai_settings set default_limit_usd = lim where id;
end $$;

revoke all on function public.is_site_owner() from public, anon;
revoke all on function public.ai_admin_overview() from public, anon;
revoke all on function public.set_ai_limit(uuid, numeric, boolean) from public, anon;
revoke all on function public.ai_default_limit() from public, anon;
revoke all on function public.set_ai_default(numeric) from public, anon;
grant execute on function public.is_site_owner() to authenticated;
grant execute on function public.ai_admin_overview() to authenticated;
grant execute on function public.set_ai_limit(uuid, numeric, boolean) to authenticated;
grant execute on function public.ai_default_limit() to authenticated;
grant execute on function public.set_ai_default(numeric) to authenticated;

notify pgrst, 'reload schema';

-- ── Photos on Cloudflare R2 (December 2026) ───────────────────────────────────
-- Which photos have moved to Cloudflare (the rest are still in Supabase Storage), and the
-- check the app server uses before handing out a link to a photo. Only the server reads these.

create table if not exists public.photos_r2 (
  path text primary key,
  supabase_deleted boolean not null default false, -- Supabase's old copy has been removed
  created_at timestamptz not null default now()
);
alter table public.photos_r2 enable row level security; -- no policies: server only

-- Of these photos, the ones the signed-in person may open: their own, or shared pieces of
-- friends (with sharing on) and their partner. "Only me" pieces, designs and fabric photos
-- stay private. Same rule as Supabase Storage uses (can_read_photo).
create or replace function public.readable_photos(paths text[])
returns setof text language sql stable security definer set search_path = public as $$
  select p from unnest(paths) as p
   where auth.uid() is not null
     and (split_part(p, '/', 1) = auth.uid()::text or public.can_read_photo(auth.uid(), p));
$$;
revoke all on function public.readable_photos(text[]) from public, anon;
grant execute on function public.readable_photos(text[]) to authenticated;

notify pgrst, 'reload schema';

-- ── Server access (December 2026) ─────────────────────────────────────────────
-- The website's server uses Supabase's secret key (the "service_role" role) for things only
-- the server may do: recording AI usage and allowances, sending notifications, saving hijab
-- points, moving photos. Newer Supabase projects don't give that role access to tables
-- automatically, so give it here. (Signed-in people are still limited by the privacy rules:
-- this only affects the server, which never runs anything people send it as SQL.)

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
-- and the same for tables added later
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

notify pgrst, 'reload schema';

-- ════════════════ ai_wallet.sql ════════════════
-- HangTag: the AI wallet (Me → AI budget).
-- Run once in Supabase → SQL Editor. Safe to run again.
--
-- The site owner enters each Google AI Studio top-up here; HangTag counts down from it as
-- AI is used, oldest top-up first, and a top-up's unused part expires after 12 months (like
-- Google's prepaid credits). "Correct the balance" adds a correction so it matches AI Studio.
-- Only the server reads and writes it (no access for signed-in users directly).

create table if not exists public.ai_wallet (
  id bigint generated always as identity primary key,
  amount_usd numeric(12, 4) not null,                    -- a top-up (more than 0) or a correction (+/-)
  kind text not null default 'topup' check (kind in ('topup', 'correction')),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null
);
alter table public.ai_wallet enable row level security; -- no policies: the server only
grant all on public.ai_wallet to service_role;
grant usage, select on all sequences in schema public to service_role;

-- When the default allowance last changed (savings for people on the default start from then).
alter table public.ai_settings add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_ai_default(lim numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_site_owner() then raise exception 'Only the site owner can change allowances.'; end if;
  if lim is not null and (lim < 0 or lim > 10000) then raise exception 'That amount is out of range.'; end if;
  update ai_settings set default_limit_usd = lim, updated_at = now() where id;
end $$;
revoke all on function public.set_ai_default(numeric) from public, anon;
grant execute on function public.set_ai_default(numeric) to authenticated;

-- Spending added up by the database (reading every row would stop at 1000 rows).
create or replace function public.ai_spend_by_day(since timestamptz)
returns table (day date, cost numeric) language sql stable set search_path = public as $$
  select (created_at at time zone 'utc')::date, sum(cost_usd)
    from ai_usage where created_at >= since group by 1 order by 1;
$$;
create or replace function public.ai_spend_by_person(since timestamptz)
returns table (user_id uuid, month date, cost numeric) language sql stable set search_path = public as $$
  select user_id, date_trunc('month', created_at at time zone 'utc')::date, sum(cost_usd)
    from ai_usage where created_at >= since group by 1, 2;
$$;
revoke all on function public.ai_spend_by_day(timestamptz) from public, anon, authenticated;
revoke all on function public.ai_spend_by_person(timestamptz) from public, anon, authenticated;
grant execute on function public.ai_spend_by_day(timestamptz) to service_role;
grant execute on function public.ai_spend_by_person(timestamptz) to service_role;


-- ─── December security audit (also in security_audit.sql) ───

-- 1. Someone who signed up without an invite (not approved) could still accept a friend or
--    partner request from a member, and then see that member's shared closet. Now only
--    approved members can see other closets, and only approved members can accept.
create or replace function public.can_view_closet(viewer uuid, owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select viewer = owner
      or (public.is_approved(viewer)
          and (public.are_partners(viewer, owner)
               or (public.are_friends(viewer, owner)
                   and coalesce((select share_with_friends from profiles where id = owner), false))));
$$;

drop policy if exists "friendships accept" on public.friendships;
create policy "friendships accept" on public.friendships for update to authenticated
  using (addressee_id = auth.uid()) with check (addressee_id = auth.uid() and public.is_approved(auth.uid()));

drop policy if exists "partnerships accept" on public.partnerships;
create policy "partnerships accept" on public.partnerships for update to authenticated
  using (addressee_id = auth.uid()) with check (addressee_id = auth.uid() and public.is_approved(auth.uid()));

-- 2. Yes/no checks about people and their measurements only make sense when signed in.
--    (The sign-up page still checks usernames and invite codes before you have an account.)
revoke execute on function public.are_friends(uuid, uuid) from public, anon;
revoke execute on function public.are_partners(uuid, uuid) from public, anon;
revoke execute on function public.can_view_closet(uuid, uuid) from public, anon;
revoke execute on function public.is_approved(uuid) from public, anon;
revoke execute on function public.body_shape(uuid) from public, anon;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
grant execute on function public.are_partners(uuid, uuid) to authenticated;
grant execute on function public.can_view_closet(uuid, uuid) to authenticated;
grant execute on function public.is_approved(uuid) to authenticated;
grant execute on function public.body_shape(uuid) to authenticated;


-- ─── Laundry, event memory, clear-out and Google Drive backups (also in wardrobe_life.sql) ───

-- ── Laundry ────────────────────────────────────────────────────────────────────
-- "I wore this" puts washable pieces in the wash; they're skipped by outfit suggestions
-- until they're marked clean. wash_after: null = decide by category (tops, bottoms, dresses).
alter table public.items add column if not exists in_wash_since date;
alter table public.items add column if not exists wash_after boolean;

create or replace function public.mark_worn(item_ids uuid[], day date default current_date)
returns void language sql security invoker set search_path = public as $$
  update items
     set prev_worn = last_worn, last_worn = day, wear_count = wear_count + 1,
         in_wash_since = case when coalesce(wash_after, category in ('top', 'bottom', 'dress'))
                              then coalesce(in_wash_since, day) else in_wash_since end
   where id = any(item_ids) and owner_id = auth.uid()
     and last_worn is distinct from day;  -- already counted today: no change
$$;
grant execute on function public.mark_worn(uuid[], date) to authenticated;

create or replace function public.unmark_worn(item_ids uuid[], day date default current_date)
returns void language sql security invoker set search_path = public as $$
  update items
     set wear_count = greatest(wear_count - 1, 0), last_worn = prev_worn, prev_worn = null,
         in_wash_since = case when in_wash_since = day then null else in_wash_since end
   where id = any(item_ids) and owner_id = auth.uid() and last_worn = day;
$$;
grant execute on function public.unmark_worn(uuid[], date) to authenticated;

-- ── Clear-out helper ───────────────────────────────────────────────────────────
-- keep_until: "keep it" (asked again after this day). leaving: on its way out.
alter table public.items add column if not exists keep_until date;
alter table public.items add column if not exists leaving text;
alter table public.items add column if not exists leaving_note text;
alter table public.items drop constraint if exists items_leaving_check;
alter table public.items add constraint items_leaving_check check (leaving is null or leaving in ('donate', 'sell', 'give'));

-- ── Event memory ───────────────────────────────────────────────────────────────
-- An outfit can say what it's for and who'll be there; each time it's worn is remembered,
-- so HangTag can warn "you wore this to the same people last Eid".
alter table public.outfits add column if not exists event text not null default '';
alter table public.outfits add column if not exists people text[] not null default '{}';
grant update (title, occasion, note, planned_for, status, reply, layout, avatar, event, people)
  on public.outfits to authenticated;

create table if not exists public.outfit_wears (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  outfit_id uuid references public.outfits (id) on delete set null,
  day date not null,
  title text not null default '',
  event text not null default '',
  people text[] not null default '{}',
  item_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create unique index if not exists outfit_wears_once on public.outfit_wears (outfit_id, day) where outfit_id is not null;
create index if not exists outfit_wears_owner on public.outfit_wears (owner_id, day desc);
alter table public.outfit_wears enable row level security;
drop policy if exists "outfit wears own" on public.outfit_wears;
create policy "outfit wears own" on public.outfit_wears for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid() and public.is_approved(auth.uid()));
grant select, insert, update, delete on public.outfit_wears to authenticated;
grant all on public.outfit_wears to service_role;

-- ── Automatic backups to Google Drive (only for people who turn them on) ──────
-- The Google permission (encrypted) and what's already been copied. Only the server reads this.
create table if not exists public.drive_backups (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  enabled boolean not null default true,
  token text not null,            -- Google refresh token, encrypted by the server
  email text,
  folder_id text,                 -- the "HangTag backup" folder in their Drive
  state jsonb not null default '{}'::jsonb,
  last_done_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
alter table public.drive_backups enable row level security; -- no policies: server only
revoke all on public.drive_backups from anon, authenticated;
grant all on public.drive_backups to service_role;

notify pgrst, 'reload schema';


-- ─── Time zones for evening reminders (also in local_time.sql) ───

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


-- ─── Feedback, error reports and "last seen" (also in feedback_errors.sql) ───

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


-- ─── Height in cm or feet and inches (also in measurements_height.sql) ───
alter table public.body_profiles add column if not exists height_units text;
alter table public.body_profiles drop constraint if exists body_profiles_height_units_check;
alter table public.body_profiles add constraint body_profiles_height_units_check check (height_units is null or height_units in ('cm', 'ftin'));
notify pgrst, 'reload schema';


-- ─── Delete my account, polls, plan limits (also in account_polls_limits.sql) ───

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


-- ─── Recently deleted, storage, wear log, selfies, speed (also in bin_storage_selfies_speed.sql) ───

-- 1. Recently deleted: deleting a piece or an outfit puts it in a bin for 30 days. Anything in
--    the bin is hidden from everyone (and every screen) by the rules below; only the bin's own
--    functions can see it, restore it or delete it for good.
alter table public.items add column if not exists deleted_at timestamptz;
alter table public.outfits add column if not exists deleted_at timestamptz;
create index if not exists items_bin_idx on public.items (owner_id, deleted_at) where deleted_at is not null;
create index if not exists outfits_bin_idx on public.outfits (owner_id, deleted_at) where deleted_at is not null;

drop policy if exists "items read" on public.items;
create policy "items read" on public.items for select to authenticated using (
  deleted_at is null
  and (owner_id = auth.uid() or (not is_private and public.can_view_closet(auth.uid(), owner_id)))
);
drop policy if exists "items update own" on public.items;
create policy "items update own" on public.items for update to authenticated
  using (owner_id = auth.uid() and deleted_at is null) with check (owner_id = auth.uid());
drop policy if exists "outfits read" on public.outfits;
create policy "outfits read" on public.outfits for select to authenticated
  using (deleted_at is null and auth.uid() in (owner_id, created_by));
drop policy if exists "outfits update" on public.outfits;
create policy "outfits update" on public.outfits for update to authenticated
  using (deleted_at is null and auth.uid() in (owner_id, created_by));

-- a piece in the bin: its photos can't be opened by friends either
create or replace function public.can_read_photo(viewer uuid, path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from items i
    where i.owner_id::text = split_part(path, '/', 1)
      and i.deleted_at is null
      and not i.is_private
      and path in (i.image_path, i.original_path, i.studio_path, i.back_path, i.back_original_path)
      and public.can_view_closet(viewer, i.owner_id)
  );
$$;

-- putting an outfit in the bin (or back) isn't an edit: the outfit checks don't apply
create or replace function public.outfits_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  partners boolean := public.are_partners(new.created_by, new.owner_id);
begin
  if tg_op = 'UPDATE' and new.deleted_at is distinct from old.deleted_at then return new; end if;
  if new.created_by = new.owner_id then return new; end if;

  if me is not null and me = new.created_by and me <> new.owner_id then
    if tg_op = 'UPDATE' and new.status is distinct from old.status
       and new.status not in ('suggested', 'idea') then
      raise exception 'Only % can accept or pass on this outfit.', 'the person it''s for';
    end if;
    if not partners then
      if new.status <> 'idea' then raise exception 'Friends can only send outfit ideas.'; end if;
      new.planned_for := null;
    end if;
  end if;

  if not partners and new.status = 'idea' and exists (
    select 1 from jsonb_array_elements(coalesce(new.layout, '[]'::jsonb)) e
    where not exists (
      select 1 from items i
      where i.id::text = e ->> 'item_id' and i.owner_id = new.owner_id and not i.is_private
    )
  ) then
    raise exception 'An outfit idea can only use their own shared clothes.';
  end if;
  return new;
end $$;

-- the bin: put in, see, take out, delete for good (your own pieces; outfits you wear or made)
create or replace function public.bin_put(kind text, ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if kind = 'item' then
    update items set deleted_at = now() where id = any(ids) and owner_id = auth.uid() and deleted_at is null;
  elsif kind = 'outfit' then
    update outfits set deleted_at = now() where id = any(ids) and auth.uid() in (owner_id, created_by) and deleted_at is null;
  else raise exception 'Unknown kind'; end if;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.bin_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.deleted_at desc) from items i
                        where i.owner_id = auth.uid() and i.deleted_at is not null), '[]'::jsonb),
    'outfits', coalesce((select jsonb_agg(to_jsonb(o) order by o.deleted_at desc) from outfits o
                        where auth.uid() in (o.owner_id, o.created_by) and o.deleted_at is not null), '[]'::jsonb)
  );
$$;

create or replace function public.bin_restore(kind text, ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if kind = 'item' then
    update items set deleted_at = null where id = any(ids) and owner_id = auth.uid() and deleted_at is not null;
  elsif kind = 'outfit' then
    update outfits set deleted_at = null where id = any(ids) and auth.uid() in (owner_id, created_by) and deleted_at is not null;
  else raise exception 'Unknown kind'; end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- deletes for good, and gives back the photos to remove (the app removes them)
create or replace function public.bin_purge(kind text, ids uuid[])
returns text[] language plpgsql security definer set search_path = public as $$
declare paths text[] := '{}';
begin
  if kind = 'item' then
    with gone as (
      delete from items where id = any(ids) and owner_id = auth.uid() and deleted_at is not null
      returning image_path, original_path, studio_path, back_path, back_original_path
    )
    select coalesce(array_agg(p) filter (where p is not null), '{}') into paths
      from gone, unnest(array[image_path, original_path, studio_path, back_path, back_original_path]) p;
  elsif kind = 'outfit' then
    delete from outfits where id = any(ids) and auth.uid() in (owner_id, created_by) and deleted_at is not null;
  else raise exception 'Unknown kind'; end if;
  return paths;
end $$;

revoke all on function public.bin_put(text, uuid[]), public.bin_list(), public.bin_restore(text, uuid[]), public.bin_purge(text, uuid[]) from public, anon;
grant execute on function public.bin_put(text, uuid[]), public.bin_list(), public.bin_restore(text, uuid[]), public.bin_purge(text, uuid[]) to authenticated;

-- 2. Seasonal storage: a piece put away (e.g. winter coats in a suitcase). Outfit ideas skip it.
alter table public.items add column if not exists stored_at date;

-- 3. A wear log: which day each piece was worn (so Wrapped can say what you wore this year).
create table if not exists public.wear_log (
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  day date not null,
  primary key (item_id, day)
);
create index if not exists wear_log_owner on public.wear_log (owner_id, day);
alter table public.wear_log enable row level security;
drop policy if exists "wear log own" on public.wear_log;
create policy "wear log own" on public.wear_log for select to authenticated using (owner_id = auth.uid());
revoke all on public.wear_log from anon, authenticated;
grant select on public.wear_log to authenticated;
grant all on public.wear_log to service_role;

create or replace function public.mark_worn(item_ids uuid[], day date default current_date)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update items
     set prev_worn = last_worn, last_worn = day, wear_count = wear_count + 1,
         in_wash_since = case when coalesce(wash_after, category in ('top', 'bottom', 'dress'))
                              then coalesce(in_wash_since, day) else in_wash_since end
   where id = any(item_ids) and owner_id = auth.uid()
     and last_worn is distinct from day;  -- already counted today: no change
  perform public.log_wear(item_ids, day, true);
end $$;
grant execute on function public.mark_worn(uuid[], date) to authenticated;

create or replace function public.unmark_worn(item_ids uuid[], day date default current_date)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update items
     set wear_count = greatest(wear_count - 1, 0), last_worn = prev_worn, prev_worn = null,
         in_wash_since = case when in_wash_since = day then null else in_wash_since end
   where id = any(item_ids) and owner_id = auth.uid() and last_worn = day;
  perform public.log_wear(item_ids, day, false);
end $$;
grant execute on function public.unmark_worn(uuid[], date) to authenticated;

-- (the log is only written here, for your own pieces)
create or replace function public.log_wear(item_ids uuid[], d date, worn boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if worn then
    insert into wear_log (owner_id, item_id, day)
    select auth.uid(), i.id, d from items i where i.id = any(item_ids) and i.owner_id = auth.uid()
    on conflict do nothing;
  else
    delete from wear_log where item_id = any(item_ids) and owner_id = auth.uid() and day = d;
  end if;
end $$;
revoke all on function public.log_wear(uuid[], date, boolean) from public, anon, authenticated;
grant execute on function public.log_wear(uuid[], date, boolean) to service_role;
-- mark_worn runs as the person, so it needs to be allowed to call it
grant execute on function public.log_wear(uuid[], date, boolean) to authenticated;

-- 4. Wear-it selfies: private mirror photos of how you wore an outfit. Only you see them.
create table if not exists public.wear_selfies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  day date not null,
  path text not null check (path like '%/selfies/%'),
  outfit_id uuid references public.outfits (id) on delete set null,
  title text not null default '' check (length(title) <= 120),
  created_at timestamptz not null default now()
);
create index if not exists wear_selfies_owner on public.wear_selfies (owner_id, day desc);
alter table public.wear_selfies enable row level security;
drop policy if exists "selfies own" on public.wear_selfies;
create policy "selfies own" on public.wear_selfies for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and split_part(path, '/', 1) = auth.uid()::text);
revoke all on public.wear_selfies from anon;
grant select, insert, delete on public.wear_selfies to authenticated;
grant all on public.wear_selfies to service_role;

-- 5. App speed report: how fast pages load on people's phones. No names: just the page, the
--    measurement and the kind of device. Kept 30 days. Server only.
create table if not exists public.web_vitals (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  page text not null check (length(page) <= 80),
  metric text not null check (metric in ('LCP', 'INP', 'CLS', 'TTFB', 'FCP')),
  value real not null,
  device text not null check (device in ('phone', 'tablet', 'computer')),
  app boolean not null default false
);
create index if not exists web_vitals_at on public.web_vitals (at);
alter table public.web_vitals enable row level security;
revoke all on public.web_vitals from anon, authenticated;
grant all on public.web_vitals to service_role;

-- the 75th percentile (what 3 in 4 visits beat) per measurement, and per page
create or replace function public.speed_report(days integer default 7)
returns jsonb language sql stable security definer set search_path = public as $$
  with recent as (select * from web_vitals where at > now() - make_interval(days => greatest(1, least(days, 30))))
  select jsonb_build_object(
    'overall', coalesce((select jsonb_agg(jsonb_build_object('metric', metric, 'p75', p75, 'n', n)) from (
        select metric, percentile_cont(0.75) within group (order by value) as p75, count(*) as n from recent group by metric) x), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('page', page, 'metric', metric, 'p75', p75, 'n', n) order by p75 desc) from (
        select page, metric, percentile_cont(0.75) within group (order by value) as p75, count(*) as n
          from recent where metric in ('LCP', 'INP') group by page, metric having count(*) >= 3) y), '[]'::jsonb),
    'phones', coalesce((select jsonb_agg(jsonb_build_object('device', device, 'p75', p75, 'n', n)) from (
        select device, percentile_cont(0.75) within group (order by value) as p75, count(*) as n
          from recent where metric = 'LCP' group by device) z), '[]'::jsonb)
  );
$$;
revoke all on function public.speed_report(integer) from public, anon, authenticated;
grant execute on function public.speed_report(integer) to service_role;

-- ════ Tailor and repairs (December 2026) ════

-- A piece that needs fixing (a missing button, a hem, a stain) stays in the closet, but outfit
-- ideas skip it until it's fixed. Friends see only that it's away being fixed; what's wrong,
-- the shop and the pickup day are in item_repairs, which only its owner can see.
alter table public.items add column if not exists repair_since date;

create table if not exists public.item_repairs (
  item_id uuid primary key references public.items (id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  what text not null default '' check (length(what) <= 200),
  shop text not null default '' check (length(shop) <= 80),
  at_shop boolean not null default false,       -- handed in (true) or still at home (false)
  due date,                                     -- the day to pick it up
  created_at timestamptz not null default now()
);
create index if not exists item_repairs_owner on public.item_repairs (owner_id, due);
alter table public.item_repairs enable row level security;
drop policy if exists "repairs own" on public.item_repairs;
create policy "repairs own" on public.item_repairs for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and exists (select 1 from public.items i where i.id = item_id and i.owner_id = auth.uid()));
revoke all on public.item_repairs from anon;
grant select, insert, update, delete on public.item_repairs to authenticated;
grant all on public.item_repairs to service_role;

-- ════ Hijab styles (December 2026) ════

-- Your own ways of tying a hijab: a name, a photo (in your own photo folder, under styles/),
-- the steps, what it's good for and which fabrics it works with. Only you can see them.
create table if not exists public.hijab_styles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  steps text not null default '' check (length(steps) <= 1500),
  photo_path text check (photo_path is null or (photo_path like '%/styles/%' and length(photo_path) <= 200)),
  good_for text[] not null default '{}' check (good_for <@ array['everyday', 'work', 'dressy', 'sport']::text[]),
  fabrics text[] not null default '{}' check (cardinality(fabrics) <= 8),
  pins smallint check (pins between 0 and 20),
  created_at timestamptz not null default now()
);
create index if not exists hijab_styles_owner on public.hijab_styles (owner_id, created_at desc);
alter table public.hijab_styles enable row level security;
drop policy if exists "hijab styles own" on public.hijab_styles;
create policy "hijab styles own" on public.hijab_styles for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and (photo_path is null or split_part(photo_path, '/', 1) = auth.uid()::text));
revoke all on public.hijab_styles from anon;
grant select, insert, update, delete on public.hijab_styles to authenticated;
grant all on public.hijab_styles to service_role;

-- Which style goes with which of your outfits (your own outfits and styles only).
create table if not exists public.outfit_styles (
  outfit_id uuid primary key references public.outfits (id) on delete cascade,
  style_id uuid not null references public.hijab_styles (id) on delete cascade,
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade
);
create index if not exists outfit_styles_style on public.outfit_styles (style_id);
alter table public.outfit_styles enable row level security;
drop policy if exists "outfit styles own" on public.outfit_styles;
create policy "outfit styles own" on public.outfit_styles for all to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.outfits o where o.id = outfit_id and o.owner_id = auth.uid())
    and exists (select 1 from public.hijab_styles s where s.id = style_id and s.owner_id = auth.uid())
  );
revoke all on public.outfit_styles from anon;
grant select, insert, update, delete on public.outfit_styles to authenticated;
grant all on public.outfit_styles to service_role;

notify pgrst, 'reload schema';
