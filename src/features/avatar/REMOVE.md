# Avatar add-on — switch off or remove

Everything for the dress-up avatar lives in `src/features/avatar/`.

## Switch it off (keeps the code, nothing is lost)

In Vercel → Settings → Environment Variables add `NEXT_PUBLIC_AVATAR` = `off`, then redeploy.
The outfit builder goes back to the board only, the avatar card disappears from **Me**,
and AI studio photos go back to the plain "sleeves straight" flat-lay.

## Remove it completely

1. Delete the folder `src/features/avatar/`.
2. Remove the lines marked `avatar add-on` in these files:
   - `src/app/(app)/settings/page.tsx` — one import and `{AVATAR_ENABLED && <AvatarSettingsCard />}`
   - `src/app/(app)/outfits/edit/page.tsx` — one import, the `view`/`avatarOpts` state, the `avatar:` line when saving,
     the On me / Board switch and the `AvatarView` block (keep the `<OutfitBoard … />`)
   - `src/app/(app)/outfits/page.tsx` — one import and the `AvatarView` block in `OutfitCard` (keep the `<OutfitBoard … />`)
   - `src/lib/types.ts` — the two `avatar?:` lines
   - `src/app/api/ai/redraw/route.ts` — the `pose` lines (use `"sleeves and legs straight and neat"`)
3. Optional, in Supabase SQL Editor:
   ```sql
   alter table public.profiles drop column if exists avatar;
   alter table public.outfits drop column if exists avatar;
   ```
