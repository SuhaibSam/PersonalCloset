export type Profile = {
  id: string;
  username: string;
  display_name: string;
  share_with_friends: boolean;
  username_confirmed: boolean;
  approved?: boolean; // joined with an invite (or was here before invites)
  can_invite?: boolean; // the site owner: the only one who can invite people
  friend_ideas?: boolean; // friends may send outfit ideas (on unless switched off)
  created_at: string;
  avatar?: { body?: "women" | "men"; gender?: string } & Record<string, unknown> | null; // body shape for studio photos
};

/** The body shape for studio photos (falls back to the old avatar setting, if one was saved). */
export function bodyOf(avatar: Profile["avatar"] | undefined): "women" | "men" | "" {
  if (avatar?.body === "women" || avatar?.body === "men") return avatar.body;
  if (/^(f|female|woman|women)$/i.test(String(avatar?.gender ?? ""))) return "women";
  if (/^(m|male|man|men)$/i.test(String(avatar?.gender ?? ""))) return "men";
  return "";
}

export type Item = {
  id: string;
  owner_id: string;
  name: string;
  category: string;
  color: string | null;
  color_hex: string | null;
  seasons: string[];
  tags: string[];
  notes: string;
  image_path: string;
  original_path: string | null;
  studio_path: string | null;
  use_studio: boolean;
  is_private: boolean;
  favorite: boolean;
  brand: string | null;
  size: string | null;
  material: string | null;
  pattern: string | null;
  formality: string | null;
  care: string | null;
  ai_description: string | null;
  back_path: string | null;
  back_original_path: string | null;
  facing?: string | null; // avatar add-on: shoes, which way the toes point
  fit?: HijabFit | HemFit | null; // avatar add-on: a hijab's points, or a top's front hem (found by AI, saved once)
  wear_count: number;
  last_worn: string | null;
  repair_since?: string | null; // tailor and repairs: away being fixed since this day (details in item_repairs)
  in_wash_since?: string | null; // laundry: in the wash since this day (set by "I wore this")
  wash_after?: boolean | null; // goes in the wash after wearing (null: by category)
  keep_until?: string | null; // clear-out: "keep it", ask again after this day
  leaving?: "donate" | "sell" | "give" | null; // clear-out: on its way out
  leaving_note?: string | null; // e.g. who it's going to
  prev_worn?: string | null; // for undoing "I wore this"
  stored_at?: string | null; // seasonal storage: put away on this day (outfit ideas skip it)
  deleted_at?: string | null; // in Recently deleted since (only the bin ever sees these)
  created_at: string;
};

/**
 * A top whose back (or inside) hangs lower than its front (a high-low hem, a peplum's back):
 * the front hem's line, left to right, as [x, y] fractions of the picture. On the mannequin the
 * part below it goes behind the trousers or skirt. `none`: checked, an ordinary hem.
 */
export type HemFit = { path: string; kind: "hem"; v?: number; front?: [number, number][]; none?: boolean };

/** Points on a hijab picture, as fractions (0-1) of its width and height. */
export type HijabFit = {
  path: string; // the picture they were found on (a new picture needs new points)
  ls: [number, number]; // [x, y] shoulder on the image's left
  rs: [number, number]; // [x, y] shoulder on the image's right
  chin?: [number, number] | null;
  crown?: [number, number] | null;
  v?: [number, number] | null; // dupatta: the lowest point of the V at the front of the neck
  kind?: "hijab" | "dupatta"; // which points these are (missing = hijab)
  none?: boolean; // checked: this picture isn't worn (no points), so the AI isn't asked again
};

export type Link = {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at: string;
};

export type LayoutEntry = { item_id: string; x: number; y: number; w: number; z: number };

export type Outfit = {
  id: string;
  owner_id: string;
  created_by: string;
  title: string;
  occasion: string;
  note: string;
  planned_for: string | null;
  status: "saved" | "suggested" | "accepted" | "declined" | "idea"; // idea: sent by a friend
  reply: string;
  layout: LayoutEntry[];
  avatar?: Record<string, unknown> | null; // avatar add-on
  event?: string; // what it's for ("Eid at Khala's")
  people?: string[]; // who'll be there
  deleted_at?: string | null; // in Recently deleted since
  created_at: string;
  updated_at: string;
};

/** One time an outfit was worn, with where and who was there (event memory). */
export type OutfitWear = {
  id: string; owner_id: string; outfit_id: string | null; day: string;
  title: string; event: string; people: string[]; item_ids: string[]; created_at: string;
};

export const displayPath = (item: Item) =>
  item.use_studio && item.studio_path ? item.studio_path : item.image_path;

export const personName = (p?: Pick<Profile, "display_name" | "username"> | null) =>
  p ? p.display_name || p.username : "Someone";
