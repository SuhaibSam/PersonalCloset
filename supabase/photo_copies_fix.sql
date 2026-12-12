-- HangTag: fix the "old copies still in Supabase" count in Admin dashboard → Photo storage.
-- Photos added after the move to Cloudflare were counted as having a Supabase copy, though
-- they never had one. This marks every photo that has no copy in Supabase as cleaned up.
-- It only changes that count: no photo is moved or deleted. Safe to run again.

update public.photos_r2 r
   set supabase_deleted = true
 where not r.supabase_deleted
   and not exists (select 1 from storage.objects o where o.bucket_id = 'wardrobe' and o.name = r.path);

-- what's left is real copies still in Supabase (0 if you've already deleted the old copies)
select count(*) as real_old_copies_in_supabase from public.photos_r2 where not supabase_deleted;
