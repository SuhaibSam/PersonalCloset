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
export const SHOULDER = COLLAR + S * 0.08; // shoulder line
export const WAIST = COLLAR + S * 0.98; // natural waist, measured on real proportions
// Front-view widths on a worn garment, relative to the shoulder width (real measurements):
export const HEM = 0.88; // a top's hem (≈ hip width plus a little ease)
export const WAISTBAND = 0.76; // trousers' waistband
export const LEG = 2.25; // full-length trousers, waistband to hem
export const WIDTH = 600;
