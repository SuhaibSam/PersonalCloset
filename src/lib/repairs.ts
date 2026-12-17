import { supabase } from "./supabase";
import type { Item } from "./types";

// Tailor and repairs. items.repair_since says a piece is away being fixed (so outfit ideas skip it,
// and friends just see "Being fixed"); the details are in item_repairs, which only you can see.

export type Repair = { item_id: string; what: string; shop: string; at_shop: boolean; due: string | null; created_at?: string };
export const FIXES = ["Button", "Hem", "Zip", "Seam", "Stain", "Tear", "Take in", "Let out", "Shorten", "Heel or sole"];

export async function myRepairs(): Promise<Repair[]> {
  const { data, error } = await supabase().from("item_repairs").select("item_id, what, shop, at_shop, due, created_at").order("due", { ascending: true, nullsFirst: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function repairOf(itemId: string): Promise<Repair | null> {
  const { data } = await supabase().from("item_repairs").select("item_id, what, shop, at_shop, due").eq("item_id", itemId).maybeSingle();
  return data;
}

/** Marks a piece as needing fixing (or updates the details). Returns the day it went away. */
export async function saveRepair(item: Pick<Item, "id" | "owner_id" | "repair_since">, r: Omit<Repair, "item_id">, today: string) {
  const db = supabase();
  const row = { item_id: item.id, what: r.what.trim().slice(0, 200), shop: r.shop.trim().slice(0, 80), at_shop: r.at_shop, due: r.due || null };
  const { error } = await db.from("item_repairs").upsert(row, { onConflict: "item_id" });
  if (error) throw new Error(error.message);
  const since = item.repair_since ?? today;
  if (!item.repair_since) {
    const { error: e2 } = await db.from("items").update({ repair_since: since }).eq("id", item.id).eq("owner_id", item.owner_id);
    if (e2) throw new Error(e2.message);
  }
  return since;
}

/** It's fixed: back in the closet. */
export async function repairDone(item: Pick<Item, "id" | "owner_id">) {
  const db = supabase();
  const { error } = await db.from("items").update({ repair_since: null }).eq("id", item.id).eq("owner_id", item.owner_id);
  if (error) throw new Error(error.message);
  await db.from("item_repairs").delete().eq("item_id", item.id);
}

/** "Pick up tomorrow", "2 days late"… */
export function dueLabel(due: string | null, today: string): { text: string; late: boolean } | null {
  if (!due) return null;
  const d = Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
  if (d < 0) return { text: `${-d} day${d === -1 ? "" : "s"} late`, late: true };
  if (d === 0) return { text: "Pick up today", late: false };
  if (d === 1) return { text: "Pick up tomorrow", late: false };
  return { text: `Pick up ${new Date(`${due}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}`, late: false };
}
