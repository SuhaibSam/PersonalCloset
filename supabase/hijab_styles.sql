-- HangTag: hijab styles (December 2026). Safe to run more than once.
-- Run in Supabase → SQL editor before uploading the update.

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
