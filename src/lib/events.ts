"use client";

import { supabase } from "./supabase";
import type { Item, Outfit, OutfitWear } from "./types";

// Event memory: each time an outfit is worn, where it was and who was there.
// When planning a new outfit for the same people (or the same event), HangTag warns if
// the main pieces were already worn in front of them.

/** Pieces people notice. Shoes, bags and jewellery are fine to repeat. */
const NOTICED = new Set(["top", "bottom", "dress", "outerwear", "accessory", "other"]);

export const cleanPeople = (list: string[]) =>
  [...new Map(list.map((p) => p.trim().replace(/\s+/g, " ")).filter(Boolean).map((p) => [p.toLowerCase(), p.slice(0, 40)])).values()].slice(0, 20);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Remember that this outfit was worn today (with the event and people, if any). */
export async function rememberWear(o: { id?: string | null; title: string; item_ids: string[] }, day: string, event = "", people: string[] = []) {
  const row = { outfit_id: o.id ?? null, day, title: o.title.slice(0, 120), event: event.trim().slice(0, 120), people: cleanPeople(people), item_ids: o.item_ids };
  const db = supabase();
  if (o.id) {
    // once a day per outfit: update the day's memory if it's already there
    const { data } = await db.from("outfit_wears").select("id").eq("outfit_id", o.id).eq("day", day).maybeSingle();
    if (data) { const { error } = await db.from("outfit_wears").update(row).eq("id", data.id); if (error) throw error; return; }
  }
  const { error } = await db.from("outfit_wears").insert(row);
  if (error) throw error;
}

/** Take back today's memory of an outfit (undo "I wore this"). */
export async function forgetWear(outfitId: string, day: string) {
  await supabase().from("outfit_wears").delete().eq("outfit_id", outfitId).eq("day", day);
}

export async function myWears(): Promise<OutfitWear[]> {
  const { data } = await supabase().from("outfit_wears").select("*").order("day", { ascending: false }).limit(1000);
  return (data ?? []) as OutfitWear[];
}

/** Names used before, most used first, for quick picking. */
export function knownPeople(wears: OutfitWear[], outfits: Outfit[] = []) {
  const n = new Map<string, { name: string; count: number }>();
  for (const p of [...wears.flatMap((w) => w.people), ...outfits.flatMap((o) => o.people ?? [])]) {
    const k = p.toLowerCase();
    n.set(k, { name: n.get(k)?.name ?? p, count: (n.get(k)?.count ?? 0) + 1 });
  }
  return [...n.values()].sort((a, b) => b.count - a.count).map((x) => x.name);
}

export type Repeat = { wear: OutfitWear; pieces: Item[]; people: string[]; sameEvent: boolean };

/**
 * Times the noticeable pieces of this outfit were already worn in front of these people
 * (or at an event with the same name). Newest first.
 */
export function repeats(itemIds: string[], items: Record<string, Item>, event: string, people: string[], wears: OutfitWear[], skipOutfit?: string, today = ""): Repeat[] {
  const noticed = itemIds.filter((id) => items[id] && NOTICED.has(items[id].category));
  if (!noticed.length || (!people.length && !event.trim())) return [];
  const out: Repeat[] = [];
  for (const w of wears) {
    if (skipOutfit && w.outfit_id === skipOutfit && w.day === today) continue;
    const overlapPeople = w.people.filter((p) => people.some((q) => same(p, q)));
    const sameEvent = Boolean(event.trim() && w.event && same(w.event, event));
    if (!overlapPeople.length && !sameEvent) continue;
    const pieces = noticed.filter((id) => w.item_ids.includes(id)).map((id) => items[id]);
    if (pieces.length) out.push({ wear: w, pieces, people: overlapPeople, sameEvent });
  }
  return out;
}

export const dayLabel = (d: string) => new Date(d + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
