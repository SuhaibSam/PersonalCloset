-- HangTag: tailor and repairs (December 2026). Safe to run more than once.
-- Run in Supabase → SQL editor before uploading the update.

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

notify pgrst, 'reload schema';
