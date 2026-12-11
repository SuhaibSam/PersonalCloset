-- HangTag: fixes from the December security audit.
-- Run once in Supabase → SQL Editor. Safe to run again.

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
