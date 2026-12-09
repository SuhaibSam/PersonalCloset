"use client";

import { supabase } from "./supabase";

/** Today's date where the person is (not UTC), as YYYY-MM-DD. */
export function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Count these pieces as worn today (each piece at most once a day). */
export async function markWorn(ids: string[]) {
  if (!ids.length) return;
  const { error } = await supabase().rpc("mark_worn", { item_ids: ids, day: localDay() });
  if (error) throw error;
}

/** Take back today's wear (undo a mistaken tap). */
export async function unmarkWorn(ids: string[]) {
  if (!ids.length) return;
  const { error } = await supabase().rpc("unmark_worn", { item_ids: ids, day: localDay() });
  if (error) throw error;
}
