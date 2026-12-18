-- HangTag database security tests. Signed in as an ordinary member, try everything a curious or
-- malicious person might, and fail loudly if any of it works. Run after supabase/schema.sql.
\set ON_ERROR_STOP on

-- people: an owner (O), two friends (A, B) and a stranger (C)
insert into auth.users(id) values
  ('00000000-0000-0000-0000-00000000000f'), ('aaaaaaaa-0000-0000-0000-000000000001'),
  ('bbbbbbbb-0000-0000-0000-000000000002'), ('cccccccc-0000-0000-0000-000000000003') on conflict do nothing;
insert into public.profiles(id, username) values
  ('00000000-0000-0000-0000-00000000000f', 'owner'), ('aaaaaaaa-0000-0000-0000-000000000001', 'aaa'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bbb'), ('cccccccc-0000-0000-0000-000000000003', 'ccc') on conflict do nothing;
update public.profiles set can_invite = true where id = '00000000-0000-0000-0000-00000000000f';
-- members joined with an invite; the stranger signed up without one
update public.profiles set approved = true where id <> 'cccccccc-0000-0000-0000-000000000003';
update public.profiles set approved = false where id = 'cccccccc-0000-0000-0000-000000000003';
insert into public.friendships(requester_id, addressee_id, status) values ('aaaaaaaa-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'accepted');
-- the stranger even got A to accept a friend request (before the December audit this exposed A's closet)
insert into public.friendships(requester_id, addressee_id, status) values ('cccccccc-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'accepted');
insert into public.items(id, owner_id, name, image_path, is_private) values
  ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'A private shirt', 'aaaaaaaa-0000-0000-0000-000000000001/1.png', true),
  ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'A shared shirt', 'aaaaaaaa-0000-0000-0000-000000000001/2.png', false);
insert into public.outfits(owner_id, created_by, title) values ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'A outfit');
insert into public.feedback(user_id, message) values ('aaaaaaaa-0000-0000-0000-000000000001', 'A feedback');
insert into public.user_prefs(user_id, tz) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Asia/Dubai');
insert into public.polls(id, owner_id, question, closes_at) values ('22222222-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Which?', now() + interval '1 hour');
insert into storage.objects(bucket_id, name) values ('wardrobe', 'aaaaaaaa-0000-0000-0000-000000000001/1.png');
select log_error('fp', 'aaaaaaaa-0000-0000-0000-000000000001', 'error', 'An error', null, null, null);

-- checks: something forbidden must fail or change nothing; something private must stay hidden
create function pg_temp.denied(q text, what text) returns void language plpgsql as $$
declare n bigint;
begin
  begin execute q; get diagnostics n = row_count;
  exception when others then return; end;           -- refused: good
  if n > 0 then raise exception 'SECURITY CHECK FAILED: %', what; end if;  -- or nothing changed
end $$;
create function pg_temp.hidden(q text, what text) returns void language plpgsql as $$
declare n bigint;
begin
  begin execute 'select count(*) from (' || q || ') x' into n;
  exception when others then return; end;
  if n > 0 then raise exception 'SECURITY CHECK FAILED: % (saw % rows)', what, n; end if;
end $$;
grant execute on function pg_temp.denied(text, text), pg_temp.hidden(text, text) to public;

-- ── as the stranger (C)
select set_config('request.jwt.sub', 'cccccccc-0000-0000-0000-000000000003', false);
set role authenticated;
select pg_temp.denied($$update public.profiles set can_invite = true where id = 'cccccccc-0000-0000-0000-000000000003'$$, 'making yourself the owner');
select pg_temp.denied($$update public.profiles set approved = true where id = 'cccccccc-0000-0000-0000-000000000003'$$, 'approving yourself without an invite');
do $$ begin if public.is_site_owner() then raise exception 'SECURITY CHECK FAILED: a member counts as the owner'; end if; end $$;
select pg_temp.hidden($$select * from public.items where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'seeing a stranger''s clothes');
select pg_temp.denied($$update public.items set name = 'hacked' where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'changing someone else''s clothes');
select pg_temp.denied($$delete from public.items where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'deleting someone else''s clothes');
select pg_temp.denied($$insert into public.items(owner_id, name, image_path) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x', 'x')$$, 'adding clothes to someone else''s closet');
select pg_temp.hidden($$select * from public.outfits where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'seeing someone else''s outfits');
select pg_temp.denied($$update public.outfits set title = 'x' where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'changing someone else''s outfits');
select pg_temp.hidden($$select * from public.feedback$$, 'reading other people''s feedback');
select pg_temp.denied($$insert into public.feedback(user_id, message) values ('cccccccc-0000-0000-0000-000000000003', 'x')$$, 'writing feedback past the server');
select pg_temp.denied($$update public.feedback set reply = 'fake'$$, 'faking a reply');
select pg_temp.hidden($$select * from public.error_reports$$, 'reading error reports');
select pg_temp.denied($$select public.log_error('x', null, 'server', 'fake', null, null, null)$$, 'writing error reports');
select pg_temp.hidden($$select * from public.user_prefs where user_id <> 'cccccccc-0000-0000-0000-000000000003'$$, 'seeing when others were last here');
select pg_temp.denied($$update public.user_prefs set tz = 'x' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'changing someone else''s settings');
select pg_temp.hidden($$select * from public.polls$$, 'reading polls past the server');
select pg_temp.hidden($$select * from public.poll_votes$$, 'reading votes past the server');
select pg_temp.denied($$insert into public.poll_votes(poll_id, voter_id, idx) values ('22222222-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003', 0)$$, 'voting past the server');
select pg_temp.hidden($$select * from public.drive_backups$$, 'reading Drive tokens');
select pg_temp.hidden($$select * from public.push_tokens where user_id <> 'cccccccc-0000-0000-0000-000000000003'$$, 'reading others'' notification tokens');
select pg_temp.hidden($$select * from public.ai_usage$$, 'reading AI spending');
select pg_temp.denied($$select public.account_files('aaaaaaaa-0000-0000-0000-000000000001')$$, 'listing someone''s files');
select pg_temp.denied($$select public.plan_usage()$$, 'reading plan usage');
select pg_temp.hidden($$select * from storage.objects where name like 'aaaaaaaa%'$$, 'seeing a stranger''s photos');
reset role;

-- ── as a friend (B): nothing while A has sharing turned off; then the shared shirt, never the private one
update public.profiles set share_with_friends = false where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('request.jwt.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
set role authenticated;
select pg_temp.hidden($$select * from public.items where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'a friend seeing a closet that isn''t shared');
reset role;
update public.profiles set share_with_friends = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated;
select pg_temp.hidden($$select * from public.items where id = '11111111-0000-0000-0000-000000000001'$$, 'a friend seeing a private piece');
do $$ begin
  if not exists (select 1 from public.items where id = '11111111-0000-0000-0000-000000000002') then raise exception 'CHECK FAILED: a friend can''t see a shared piece'; end if;
end $$;
select pg_temp.denied($$update public.items set name = 'x' where id = '11111111-0000-0000-0000-000000000002'$$, 'a friend changing a shared piece');
reset role;

-- ── the stranger, now a "friend" of A without an invite: still sees nothing
select set_config('request.jwt.sub', 'cccccccc-0000-0000-0000-000000000003', false);
set role authenticated;
select pg_temp.hidden($$select * from public.items where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'a member without an invite seeing a friend''s closet');
reset role;

-- ── Recently deleted, wear log, selfies, speed report (December 2026)
reset role;
insert into public.wear_selfies(owner_id, day, path) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date, 'aaaaaaaa-0000-0000-0000-000000000001/selfies/1.jpg');
insert into public.web_vitals(page, metric, value, device) values ('/today', 'LCP', 1200, 'phone');
select set_config('request.jwt.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
set role authenticated;
-- a friend (B) can't bin, restore or delete A's shared shirt for good
select public.bin_put('item', array['11111111-0000-0000-0000-000000000002']::uuid[]);
select public.bin_purge('item', array['11111111-0000-0000-0000-000000000002']::uuid[]);
reset role;
do $$ begin
  if (select deleted_at from public.items where id = '11111111-0000-0000-0000-000000000002') is not null then raise exception 'SECURITY CHECK FAILED: a friend binned someone else''s piece'; end if;
end $$;
set role authenticated;
select pg_temp.denied($$update public.items set deleted_at = now() where id = '11111111-0000-0000-0000-000000000002'$$, 'a friend binning a piece directly');
select pg_temp.denied($$insert into public.wear_log(owner_id, item_id, day) values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', current_date)$$, 'writing someone''s wear log');
select public.log_wear(array['11111111-0000-0000-0000-000000000002']::uuid[], current_date, true);
select pg_temp.hidden($$select * from public.wear_log$$, 'logging a wear on someone else''s piece');
select pg_temp.hidden($$select * from public.wear_selfies$$, 'seeing someone''s selfies');
select pg_temp.denied($$insert into public.wear_selfies(owner_id, day, path) values ('aaaaaaaa-0000-0000-0000-000000000001', current_date, 'aaaaaaaa-0000-0000-0000-000000000001/selfies/x.jpg')$$, 'adding a selfie to someone else''s lookbook');
select pg_temp.denied($$insert into public.wear_selfies(day, path) values (current_date, 'aaaaaaaa-0000-0000-0000-000000000001/selfies/x.jpg')$$, 'listing someone else''s photo as your selfie');
select pg_temp.denied($$insert into public.wear_selfies(day, path) values (current_date, 'bbbbbbbb-0000-0000-0000-000000000002/1.png')$$, 'a selfie outside the selfies folder');
select pg_temp.denied($$delete from public.wear_selfies$$, 'deleting someone''s selfies');
do $$ begin
  if public.can_read_photo('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001/selfies/1.jpg') then raise exception 'SECURITY CHECK FAILED: a friend can open a selfie'; end if;
end $$;
select pg_temp.hidden($$select * from public.web_vitals$$, 'reading speed measurements');
select pg_temp.denied($$insert into public.web_vitals(page, metric, value, device) values ('/x', 'LCP', 1, 'phone')$$, 'writing speed measurements past the server');
select pg_temp.denied($$select public.speed_report(7)$$, 'reading the speed report');
reset role;
-- A bins the shirt: friends stop seeing it and its photo, and can't bring it back
select set_config('request.jwt.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
set role authenticated;
do $$ begin
  if public.bin_put('item', array['11111111-0000-0000-0000-000000000002']::uuid[]) <> 1 then raise exception 'CHECK FAILED: binning your own piece'; end if;
end $$;
reset role;
select set_config('request.jwt.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
set role authenticated;
select pg_temp.hidden($$select * from public.items where id = '11111111-0000-0000-0000-000000000002'$$, 'a friend seeing a deleted piece');
select pg_temp.hidden($$select * from jsonb_array_elements(public.bin_list() -> 'items')$$, 'a friend seeing someone''s Recently deleted');
select public.bin_restore('item', array['11111111-0000-0000-0000-000000000002']::uuid[]);
do $$ begin
  if public.can_read_photo('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001/2.png') then raise exception 'SECURITY CHECK FAILED: a deleted piece''s photo is still visible'; end if;
end $$;
reset role;
do $$ begin
  if (select deleted_at from public.items where id = '11111111-0000-0000-0000-000000000002') is null then raise exception 'SECURITY CHECK FAILED: a friend restored someone else''s piece'; end if;
end $$;
select set_config('request.jwt.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
set role authenticated;
select public.bin_restore('item', array['11111111-0000-0000-0000-000000000002']::uuid[]);
reset role;

-- ── Tailor and repairs (December 2026)
reset role;
insert into public.item_repairs(item_id, owner_id, what, shop) values ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Missing button', 'Ali Tailors');
select set_config('request.jwt.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
set role authenticated;
select pg_temp.hidden($$select * from public.item_repairs$$, 'a friend seeing what needs fixing');
select pg_temp.denied($$update public.item_repairs set shop = 'x'$$, 'a friend changing a repair');
select pg_temp.denied($$delete from public.item_repairs$$, 'a friend deleting a repair');
select pg_temp.denied($$insert into public.item_repairs(item_id, what) values ('11111111-0000-0000-0000-000000000002', 'x')$$, 'a repair on someone else''s piece');
select pg_temp.denied($$insert into public.item_repairs(item_id, owner_id, what) values ('11111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'x')$$, 'a repair in someone else''s name');
select pg_temp.denied($$update public.items set repair_since = current_date where id = '11111111-0000-0000-0000-000000000002'$$, 'a friend marking a piece as being fixed');
reset role;
select set_config('request.jwt.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
set role authenticated;
do $$ begin
  if (select count(*) from public.item_repairs) <> 1 then raise exception 'CHECK FAILED: the owner can''t see their repair'; end if;
end $$;
reset role;

-- ── Hijab styles (December 2026)
reset role;
insert into public.hijab_styles(id, owner_id, name, photo_path) values ('55555555-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Everyday wrap', 'aaaaaaaa-0000-0000-0000-000000000001/styles/1.jpg');
insert into public.outfits(id, owner_id, created_by, title) values ('66666666-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'B outfit');
insert into public.hijab_styles(id, owner_id, name) values ('55555555-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'B style');
select set_config('request.jwt.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
set role authenticated;
select pg_temp.hidden($$select * from public.hijab_styles where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'a friend seeing someone''s hijab styles');
select pg_temp.denied($$update public.hijab_styles set name = 'x' where id = '55555555-0000-0000-0000-000000000001'$$, 'a friend changing someone''s style');
select pg_temp.denied($$delete from public.hijab_styles where id = '55555555-0000-0000-0000-000000000001'$$, 'a friend deleting someone''s style');
select pg_temp.denied($$insert into public.hijab_styles(owner_id, name) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x')$$, 'a style in someone else''s name');
select pg_temp.denied($$insert into public.hijab_styles(name, photo_path) values ('x', 'aaaaaaaa-0000-0000-0000-000000000001/styles/1.jpg')$$, 'someone else''s photo as your style');
select pg_temp.denied($$insert into public.hijab_styles(name, photo_path) values ('x', 'bbbbbbbb-0000-0000-0000-000000000002/items/1.png')$$, 'a style photo outside the styles folder');
select pg_temp.denied($$insert into public.outfit_styles(outfit_id, style_id) values ('66666666-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001')$$, 'linking someone else''s style to your outfit');
select pg_temp.denied($$insert into public.outfit_styles(outfit_id, style_id) values ((select id from public.outfits where owner_id = 'aaaaaaaa-0000-0000-0000-000000000001' limit 1), '55555555-0000-0000-0000-000000000002')$$, 'linking your style to someone else''s outfit');
do $$ begin
  if public.can_read_photo('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001/styles/1.jpg') then raise exception 'SECURITY CHECK FAILED: a friend can open a hijab style photo'; end if;
end $$;
-- your own: allowed
do $$ begin
  insert into public.outfit_styles(outfit_id, style_id) values ('66666666-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000002');
  if (select count(*) from public.outfit_styles) <> 1 then raise exception 'CHECK FAILED: linking your own style to your own outfit'; end if;
end $$;
reset role;
select set_config('request.jwt.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
set role authenticated;
select pg_temp.hidden($$select * from public.outfit_styles$$, 'seeing someone''s outfit styles');
reset role;

-- ── signed out
set role anon;
select pg_temp.hidden($$select * from public.items$$, 'signed out: seeing clothes');
select pg_temp.hidden($$select * from public.profiles where can_invite$$, 'signed out: finding the owner');
select pg_temp.hidden($$select * from public.feedback$$, 'signed out: reading feedback');
select pg_temp.hidden($$select * from public.wear_selfies$$, 'signed out: seeing selfies');
select pg_temp.hidden($$select * from public.item_repairs$$, 'signed out: seeing repairs');
select pg_temp.hidden($$select * from public.hijab_styles$$, 'signed out: seeing hijab styles');
select pg_temp.denied($$select public.bin_list()$$, 'signed out: reading Recently deleted');
select pg_temp.denied($$insert into public.web_vitals(page, metric, value, device) values ('/x', 'LCP', 1, 'phone')$$, 'signed out: writing speed measurements');
reset role;

\echo 'All database security checks passed.'
