-- HangTag: laundry, event memory, clear-out and Google Drive backups.
-- Run once in Supabase → SQL Editor. Safe to run again.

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
