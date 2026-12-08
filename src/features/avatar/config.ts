// ─────────────────────────────────────────────────────────────────────────────
// Outfit "look" add-on (invisible mannequin). Everything lives in this folder.
//
// To switch it off:   set NEXT_PUBLIC_AVATAR=off in Vercel and redeploy.
// To remove it:       see REMOVE.md in this folder.
// ─────────────────────────────────────────────────────────────────────────────

export const AVATAR_ENABLED = process.env.NEXT_PUBLIC_AVATAR !== "off";

/** Stored in outfits.avatar */
export type OutfitAvatarOptions = { tucked?: boolean };

/** Layout of the invisible mannequin, in SVG units (shoulder width S, centre x CX). */
export const CX = 300;
export const S = 200; // shoulder width
export const COLLAR = 180; // y of the back of the collar
export const WAIST = COLLAR + S * 0.98; // natural waist, measured on real proportions
export const WIDTH = 600;
