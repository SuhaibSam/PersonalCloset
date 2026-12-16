-- HangTag: Recently deleted, Seasonal storage, a wear log (for Wrapped), Wear-it selfies and
-- the app speed report. Run once in Supabase → SQL Editor. Safe to run again.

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

notify pgrst, 'reload schema';
