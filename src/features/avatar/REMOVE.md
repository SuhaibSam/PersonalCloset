# Outfit "look" add-on (invisible mannequin) — switch off or remove

Everything lives in `src/features/avatar/`.

## Switch it off (keeps the code, nothing is lost)

In Vercel → Settings → Environment Variables add `NEXT_PUBLIC_AVATAR` = `off`, then redeploy.
The outfit builder goes back to the board only, and new AI studio photos of clothes go back to
flat-lay style (instead of invisible-mannequin style).

## Remove it completely

1. Delete the folder `src/features/avatar/`.
2. Remove the lines marked `avatar add-on` in:
   - `src/app/(app)/outfits/edit/page.tsx` — one import, the `view`/`avatarOpts` state, the `avatar:` line when saving,
     the Look / Board switch and the `AvatarView` block (keep the `<OutfitBoard … />`)
   - `src/app/(app)/outfits/page.tsx` — one import and the `AvatarView` block in `OutfitCard` (keep the `<OutfitBoard … />`)
   - `src/lib/types.ts` — the `avatar?:` and `facing?:` lines
   - `src/app/api/ai/redraw/route.ts` — the `GHOST` constant and the two `if (GHOST …)` blocks
3. Optional, in Supabase SQL Editor:
   ```sql
   alter table public.profiles drop column if exists avatar;
   alter table public.outfits drop column if exists avatar;
   alter table public.items drop column if exists facing;
   ```
