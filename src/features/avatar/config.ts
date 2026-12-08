// ─────────────────────────────────────────────────────────────────────────────
// Avatar add-on. Everything for the dress-up avatar lives in this folder.
//
// To switch it off:   set NEXT_PUBLIC_AVATAR=off in Vercel and redeploy.
// To remove it:       see REMOVE.md in this folder.
// ─────────────────────────────────────────────────────────────────────────────

export const AVATAR_ENABLED = process.env.NEXT_PUBLIC_AVATAR !== "off";

export type Gender = "male" | "female";
export type Hair = "none" | "short" | "medium" | "long" | "bun";
export type Build = "slim" | "regular" | "broad";

/** Stored in profiles.avatar */
export type AvatarSettings = { gender: Gender; skin: number; hair: Hair; build: Build };

/** Stored in outfits.avatar */
export type OutfitAvatarOptions = { tucked?: boolean };

export const SKIN_TONES = ["#f6dccb", "#eac0a2", "#d7a17c", "#b57a52", "#8d5636", "#5e3a22"];
export const HAIR_COLOR = "#2a201a";

export const HAIR_OPTIONS: { id: Hair; label: string }[] = [
  { id: "none", label: "None" },
  { id: "short", label: "Short" },
  { id: "medium", label: "Medium" },
  { id: "long", label: "Long" },
  { id: "bun", label: "Bun" },
];

export const BUILD_OPTIONS: { id: Build; label: string }[] = [
  { id: "slim", label: "Slim" },
  { id: "regular", label: "Regular" },
  { id: "broad", label: "Broader" },
];

export const defaultSettings = (gender: Gender): AvatarSettings => ({
  gender, skin: 2, hair: gender === "male" ? "short" : "long", build: "regular",
});
