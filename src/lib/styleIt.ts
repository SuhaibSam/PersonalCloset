import { colourScore, FORMAL } from "./finishLook.ts";
import { available, seasonNow, type Season } from "./seasons.ts";
import type { Item } from "./types.ts";

// "Style it 5 ways": five different outfits built around one piece, from easy to dressed up,
// using your own clothes. And "orphans": pieces nothing in your closet goes with.
// Same simple rules as Finish the look: colour (neutrals go with anything; matching, close or
// opposite colours work), how dressy each piece is, and the season. No AI.

export type Look = { label: string; pieces: Item[]; level: number };

const LOOKS = [
  { label: "Easy and relaxed", level: 0.5 },
  { label: "Everyday", level: 1 },
  { label: "Smart casual", level: 2 },
  { label: "For work", level: 2.3 },
  { label: "Dressed up", level: 3 },
];
const level = (i: Item) => FORMAL[i.formality ?? ""];

// what a piece needs around it to make an outfit
const NEEDS: Record<string, string[][]> = {
  top: [["bottom"]],
  bottom: [["top"]],
  dress: [[]],
  outerwear: [["dress"], ["top", "bottom"]],
  shoes: [["dress"], ["top", "bottom"]],
  bag: [["dress"], ["top", "bottom"]],
  jewelry: [["dress"], ["top", "bottom"]],
  accessory: [["dress"], ["top", "bottom"]],
};

/** How well a piece fits with the ones already chosen, for a look this dressy. */
function fit(p: Item, chosen: Item[], target: number, season: Season, used: Map<string, number>) {
  let s = colourScore(p, chosen).score;
  if (s < 0) return -99; // a clash
  const f = level(p);
  if (f !== undefined) s -= Math.abs(f - target) * 1.1;
  if (p.seasons?.length && !p.seasons.includes(season)) s -= 1.5;
  s -= (used.get(p.id) ?? 0) * 1.2;                // spread the five looks over different pieces
  if (p.favorite) s += 0.2;
  s += Math.min(0.4, (p.wear_count ?? 0) * 0.02); // a little nudge towards what you actually like
  return s;
}

function best(pool: Item[], cat: string, chosen: Item[], target: number, season: Season, used: Map<string, number>, min = 0) {
  let top: { p: Item; s: number } | null = null;
  for (const p of pool) {
    if (p.category !== cat || chosen.some((c) => c.id === p.id)) continue;
    const s = fit(p, chosen, target, season, used);
    if (s > min && (!top || s > top.s)) top = { p, s };
  }
  return top;
}

/** Up to five looks around `piece`, from relaxed to dressed up (fewer if the closet can't make them). */
export function styleIt(piece: Item, closet: Item[], season: Season = seasonNow()): Look[] {
  const pool = closet.filter((i) => i.id !== piece.id && i.owner_id === piece.owner_id && available(i));
  const used = new Map<string, number>();
  const looks: Look[] = [];
  const seen = new Set<string>();
  const options = NEEDS[piece.category] ?? NEEDS.accessory;
  for (const { label, level: target } of LOOKS) {
    let made: { pieces: Item[]; score: number } | null = null;
    for (const core of options) {
      const chosen = [piece];
      let score = 0, ok = true;
      for (const cat of core) {
        const b = best(pool, cat, chosen, target, season, used);
        if (!b) { ok = false; break; }
        chosen.push(b.p); score += b.s;
      }
      if (!ok) continue;
      // the finishing touches: shoes, then a bag or jewellery, a jacket when the look is dressier
      for (const cat of ["shoes", "bag", "jewelry", ...(target >= 2 ? ["outerwear"] : [])]) {
        if (chosen.some((c) => c.category === cat)) continue;
        const b = best(pool, cat, chosen, target, season, used, cat === "shoes" ? 0 : 1.2);
        if (b) { chosen.push(b.p); score += b.s * 0.5; }
      }
      if (!made || score > made.score) made = { pieces: chosen, score };
    }
    if (!made || made.pieces.length < 2) continue;
    const key = made.pieces.map((p) => p.id).sort().join();
    if (seen.has(key)) continue; // the same outfit twice isn't five ways
    seen.add(key);
    made.pieces.forEach((p) => p.id !== piece.id && used.set(p.id, (used.get(p.id) ?? 0) + 1));
    looks.push({ label, pieces: made.pieces, level: target });
  }
  return looks;
}

/** Tops, bottoms and dresses that nothing in your closet goes with (a top with no bottom that works…). */
export function orphans(closet: Item[]): { item: Item; why: string }[] {
  const mine = closet.filter((i) => !i.leaving);
  const out: { item: Item; why: string }[] = [];
  const partners = (i: Item, cat: string) => mine.filter((p) => p.category === cat && p.id !== i.id).some((p) => {
    if (colourScore(p, [i]).score < 0) return false;
    const a = level(i), b = level(p);
    return a === undefined || b === undefined || Math.abs(a - b) <= 1.5;
  });
  for (const i of mine) {
    if (i.category === "top" && !partners(i, "bottom")) out.push({ item: i, why: "No bottoms go with it" });
    else if (i.category === "bottom" && !partners(i, "top")) out.push({ item: i, why: "No tops go with it" });
    else if ((i.category === "top" || i.category === "bottom" || i.category === "dress") && !partners(i, "shoes") && mine.some((p) => p.category === "shoes"))
      out.push({ item: i, why: "No shoes go with it" });
  }
  return out;
}
