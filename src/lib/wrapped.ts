import { coloursFromName } from "./colourNames.ts";
import type { Item, OutfitWear } from "./types.ts";

// HangTag Wrapped: your year in clothes. Worked out on the phone from your own pieces, the outfits
// you marked as worn (outfit_wears) and the per-piece wear log (wear_log, from December 2026).
// Pieces' all-time counts fill in where the log is newer than the year.

export type WearLog = { item_id: string; day: string };
export type Wrapped = {
  year: number;
  days: number;                 // days you marked something as worn
  outfits: number;              // outfits worn (counting repeats)
  busiestMonth: string | null;
  topPieces: { item: Item; times: number }[];
  colours: { name: string; hex: string; share: number }[];
  rediscovered: { item: Item; gap: number } | null; // worn again after the longest break
  added: number;
  addedTop: string | null;      // the category you added most of
  unworn: Item[];               // owned all year, never worn
  occasion: string | null;      // what you dressed for most
  personality: { title: string; line: string };
  enough: boolean;              // enough to make a Wrapped at all
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CATS: Record<string, string> = { top: "tops", bottom: "bottoms", dress: "dresses", outerwear: "jackets and coats", shoes: "shoes", bag: "bags", jewelry: "jewellery", accessory: "accessories", other: "other pieces" };
const NEUTRAL = /\b(black|white|grey|gray|cream|ivory|beige|nude|camel|tan|taupe|navy|denim|khaki|charcoal|stone|sand|off-white)\b/i;

// a colour's everyday family: "mustard yellow" → "Yellow", "emerald" → "Green"
function family(name: string | null): string | null {
  if (!name) return null;
  const n = name.toLowerCase();
  for (const [k, v] of [["navy", "Navy"], ["denim", "Denim"], ["black", "Black"], ["white", "White"], ["cream", "Cream"], ["ivory", "Cream"], ["beige", "Beige"],
    ["camel", "Camel"], ["tan", "Camel"], ["grey", "Grey"], ["gray", "Grey"], ["charcoal", "Grey"], ["brown", "Brown"], ["khaki", "Khaki"], ["olive", "Olive"],
    ["red", "Red"], ["burgundy", "Burgundy"], ["maroon", "Burgundy"], ["pink", "Pink"], ["blush", "Pink"], ["orange", "Orange"], ["rust", "Rust"],
    ["yellow", "Yellow"], ["mustard", "Mustard"], ["gold", "Gold"], ["green", "Green"], ["emerald", "Green"], ["sage", "Sage"], ["teal", "Teal"],
    ["blue", "Blue"], ["purple", "Purple"], ["lilac", "Lilac"], ["lavender", "Lilac"], ["silver", "Silver"]] as const) {
    if (new RegExp(`\\b${k}\\b`).test(n)) return v;
  }
  return name.split(/\s+/).pop()!.replace(/^\w/, (c) => c.toUpperCase());
}

export function wrapped(items: Item[], wears: OutfitWear[], log: WearLog[], year: number): Wrapped {
  const inYear = (d: string | null | undefined) => Boolean(d && d.startsWith(`${year}-`));
  const byId = new Map(items.map((i) => [i.id, i]));
  const yearWears = wears.filter((w) => inYear(w.day));
  const yearLog = log.filter((l) => inYear(l.day) && byId.has(l.item_id));

  // days dressed: from the log and from outfits worn
  const dayset = new Set([...yearLog.map((l) => l.day), ...yearWears.map((w) => w.day)]);
  const perMonth = new Array(12).fill(0);
  for (const d of dayset) perMonth[Number(d.slice(5, 7)) - 1]++;
  const busiest = Math.max(...perMonth);

  // times each piece was worn this year: the log, plus outfits worn before the log existed
  const times = new Map<string, number>();
  const logged = new Set(yearLog.map((l) => `${l.item_id}:${l.day}`));
  for (const l of yearLog) times.set(l.item_id, (times.get(l.item_id) ?? 0) + 1);
  for (const w of yearWears) for (const id of w.item_ids ?? []) {
    if (!byId.has(id) || logged.has(`${id}:${w.day}`)) continue;
    logged.add(`${id}:${w.day}`);
    times.set(id, (times.get(id) ?? 0) + 1);
  }
  // no history this year at all: fall back to pieces last worn this year, with their all-time count
  if (!times.size) for (const i of items) if (inYear(i.last_worn) && i.wear_count > 0) times.set(i.id, i.wear_count);

  const topPieces = [...times].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ item: byId.get(id)!, times: n }));

  // colours you wore, weighted by how often
  const tally = new Map<string, { n: number; hex: string }>();
  let total = 0;
  for (const [id, n] of times) {
    const it = byId.get(id)!;
    const f = family(it.color);
    if (!f) continue;
    const hex = coloursFromName(it.color)?.[0] ?? it.color_hex ?? "#888888";
    const t = tally.get(f) ?? { n: 0, hex };
    t.n += n; tally.set(f, t); total += n;
  }
  const colours = [...tally].sort((a, b) => b[1].n - a[1].n).slice(0, 4).map(([name, t]) => ({ name, hex: t.hex, share: total ? t.n / total : 0 }));

  // rediscovered: the longest break between two wears of the same piece (at least 60 days)
  let rediscovered: Wrapped["rediscovered"] = null;
  const daysOf = new Map<string, string[]>();
  for (const k of logged) { const [id, d] = [k.slice(0, k.indexOf(":")), k.slice(k.indexOf(":") + 1)]; daysOf.set(id, [...(daysOf.get(id) ?? []), d]); }
  for (const l of log) if (!inYear(l.day) && l.day < `${year}-01-01` && byId.has(l.item_id)) daysOf.set(l.item_id, [...(daysOf.get(l.item_id) ?? []), l.day]);
  for (const [id, ds] of daysOf) {
    const sorted = [...new Set(ds)].sort();
    for (let k = 1; k < sorted.length; k++) {
      if (!inYear(sorted[k])) continue;
      const gap = Math.round((Date.parse(sorted[k]) - Date.parse(sorted[k - 1])) / 864e5);
      if (gap >= 60 && (!rediscovered || gap > rediscovered.gap)) rediscovered = { item: byId.get(id)!, gap };
    }
  }

  const addedList = items.filter((i) => inYear(i.created_at));
  const catCount = new Map<string, number>();
  for (const i of addedList) catCount.set(i.category, (catCount.get(i.category) ?? 0) + 1);
  const addedTopCat = [...catCount].sort((a, b) => b[1] - a[1])[0]?.[0];

  // owned since before the autumn and not worn all year
  const unworn = items.filter((i) => i.created_at < `${year}-10-01` && !times.has(i.id) && !inYear(i.last_worn) && !i.leaving);

  const occ = new Map<string, number>();
  for (const w of yearWears) { const e = (w.event || "").trim(); if (e) occ.set(e.toLowerCase(), (occ.get(e.toLowerCase()) ?? 0) + 1); }
  const occTop = [...occ].sort((a, b) => b[1] - a[1])[0];

  return {
    year, days: dayset.size, outfits: yearWears.length,
    busiestMonth: busiest > 0 ? MONTHS[perMonth.indexOf(busiest)] : null,
    topPieces, colours, rediscovered,
    added: addedList.length, addedTop: addedTopCat ? CATS[addedTopCat] ?? null : null,
    unworn, occasion: occTop && occTop[1] >= 2 ? occTop[0] : null,
    personality: personality(items, times, colours),
    enough: dayset.size >= 3 || times.size >= 3,
  };
}

/** A light-hearted style "type", from simple rules about what you wore. */
export function personality(items: Item[], times: Map<string, number>, colours: Wrapped["colours"]) {
  const worn = [...times.keys()].map((id) => items.find((i) => i.id === id)).filter(Boolean) as Item[];
  const wears = [...times.values()].reduce((a, b) => a + b, 0);
  const neutralShare = colours.filter((c) => NEUTRAL.test(c.name)).reduce((a, c) => a + c.share, 0);
  const formal = worn.filter((i) => i.formality === "formal" || i.formality === "smart casual").length / Math.max(1, worn.length);
  const comfy = worn.filter((i) => i.formality === "lounge" || i.formality === "sport").length / Math.max(1, worn.length);
  const variety = worn.length / Math.max(1, wears);           // 1: never repeat; low: same few pieces
  const accessories = worn.filter((i) => ["jewelry", "accessory", "bag"].includes(i.category)).length / Math.max(1, worn.length);

  if (wears < 5) return { title: "The fresh start", line: "Your style story is just getting going. Next year's Wrapped will have plenty to say." };
  if (colours[0] && colours[0].share >= 0.45 && !NEUTRAL.test(colours[0].name)) return { title: "The colour devotee", line: `${colours[0].name} is your signature, and you wear it with confidence.` };
  if (accessories >= 0.35) return { title: "The finisher", line: "You know it's the details that make a look. Your accessories work hard." };
  if (formal >= 0.5) return { title: "The polished one", line: "Always put together. You dress for the occasion, and then some." };
  if (comfy >= 0.45) return { title: "The comfort connoisseur", line: "Easy, relaxed and still you. Comfort is your power move." };
  if (neutralShare >= 0.65 && variety < 0.5) return { title: "The minimalist", line: "A tight edit of neutrals you love and wear on repeat. Effortless." };
  if (variety >= 0.6) return { title: "The explorer", line: "You rarely wear the same thing twice. Your whole closet gets a turn." };
  if (neutralShare < 0.4) return { title: "The colour mixer", line: "You don't stick to one shade. Bright, bold and always different." };
  return { title: "The classic", line: "Reliable favourites, styled your way. Timeless never goes out of style." };
}

/** Wrapped shows in December and January (for the year just gone in January). */
export function wrappedYear(now = new Date()) {
  const m = now.getMonth();
  return m === 11 ? now.getFullYear() : m === 0 ? now.getFullYear() - 1 : null;
}
