"use client";

import { supabase } from "./supabase";
import type { Item } from "./types";

// Laundry: "I wore this" puts washable pieces in the wash (done in the database, see mark_worn),
// and outfit suggestions skip them until they're back.

export const WASHED_BY_DEFAULT = new Set(["top", "bottom", "dress"]);

/** Does this piece go in the wash after it's worn? (Its own setting, else by category.) */
export const washes = (i: Pick<Item, "wash_after" | "category">) => i.wash_after ?? WASHED_BY_DEFAULT.has(i.category);

export const inWash = (i: Pick<Item, "in_wash_since">) => Boolean(i.in_wash_since);

/** Back from the wash. */
export async function markClean(ids: string[]) {
  if (!ids.length) return;
  const { error } = await supabase().from("items").update({ in_wash_since: null }).in("id", ids);
  if (error) throw error;
}

/** Put in the wash by hand (worn somewhere without telling HangTag). */
export async function markDirty(ids: string[], day: string) {
  if (!ids.length) return;
  const { error } = await supabase().from("items").update({ in_wash_since: day }).in("id", ids);
  if (error) throw error;
}
