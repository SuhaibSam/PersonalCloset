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

/**
 * The wearer's proportions, relative to the shoulder width. The default is an average
 * build; with body measurements (Me → Your measurements) they're the person's own.
 */
export type MannequinShape = {
  torso: number; // back of the collar to the natural waist
  hem: number; // a top's hem (≈ hip width plus a little ease)
  waistband: number; // trousers' waistband
  leg: number; // full-length trousers, waistband to hem
};
export const DEFAULT_SHAPE: MannequinShape = { torso: 0.98, hem: 0.88, waistband: 0.76, leg: 2.25 };
export const WIDTH = 600;
