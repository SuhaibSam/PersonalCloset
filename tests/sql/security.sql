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

-- ── signed out
set role anon;
select pg_temp.hidden($$select * from public.items$$, 'signed out: seeing clothes');
select pg_temp.hidden($$select * from public.profiles where can_invite$$, 'signed out: finding the owner');
select pg_temp.hidden($$select * from public.feedback$$, 'signed out: reading feedback');
reset role;

\echo 'All database security checks passed.'
