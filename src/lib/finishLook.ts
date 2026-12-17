import { coloursFromName } from "./colourNames.ts";
import { available, seasonNow, type Season } from "./seasons.ts";
import type { Item } from "./types.ts";

// "Finish the look": for an outfit that has its main pieces, suggest the finishing touches
// (shoes, a bag, a scarf or hijab, jewellery) from what's available, by colour, formality and season.
// Simple colour rules, no AI: neutrals go with anything, a colour already in the outfit ties it
// together, its complement or a near neighbour adds interest; a clashing hue scores low.

export type Slot = "shoes" | "bag" | "accessory" | "jewelry";
export const SLOTS: { id: Slot; label: string }[] = [
  { id: "shoes", label: "Shoes" },
  { id: "bag", label: "Bag" },
  { id: "accessory", label: "Scarf, hijab & more" },
  { id: "jewelry", label: "Jewellery" },
];
export type Suggestion = { item: Item; why: string; score: number };

type HSL = { h: number; s: number; l: number };
export function hsl(hex: string): HSL | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

/** The colour of a piece: from its colour name if we know it, otherwise from the photo. */
export function colourOf(i: Pick<Item, "color" | "color_hex">): HSL | null {
  const hex = coloursFromName(i.color)?.[0] ?? i.color_hex;
  return hex ? hsl(hex) : null;
}
// black, white, grey, beige, camel, navy, denim-ish blues: go with nearly anything
const NEUTRAL_WORDS = /\b(black|white|grey|gray|cream|ivory|beige|nude|camel|tan|taupe|navy|denim|silver|gold|khaki|off-white|charcoal|stone|sand)\b/i;
export const isNeutral = (i: Pick<Item, "color" | "color_hex">) => {
  if (i.color && NEUTRAL_WORDS.test(i.color)) return true;
  const c = colourOf(i);
  return Boolean(c && (c.s < 0.18 || c.l < 0.12 || c.l > 0.92));
};
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

export const FORMAL: Record<string, number> = { lounge: 0, sport: 0, casual: 1, "smart casual": 2, formal: 3 };

export function colourScore(piece: Pick<Item, "color" | "color_hex">, outfit: Pick<Item, "color" | "color_hex">[]): { score: number; why: string } {
  if (isNeutral(piece)) return { score: 2, why: "a neutral, goes with anything" };
  const c = colourOf(piece);
  if (!c) return { score: 1, why: "" };
  const hues = outfit.filter((o) => !isNeutral(o)).map(colourOf).filter((x): x is HSL => Boolean(x));
  if (!hues.length) return { score: 2.5, why: "a pop of colour" }; // an all-neutral outfit takes any colour
  let best = { score: -1, why: "" }; // stays -1 when every colour in the outfit clashes
  for (const h of hues) {
    const gap = hueGap(c.h, h.h);
    const next = gap <= 25 ? { score: 3, why: "matches a colour in the outfit" }
      : gap >= 160 ? { score: 2.2, why: "a contrast that works" }
      : gap <= 50 ? { score: 2, why: "a colour close to the outfit's" }
      : { score: -1, why: "" };
    if (next.score > best.score) best = next;
  }
  return best;
}

/** What's missing: the finishing-touch slots the outfit doesn't have yet. */
export function missingSlots(outfit: Item[]): Slot[] {
  const has = new Set(outfit.map((i) => i.category));
  return SLOTS.map((s) => s.id).filter((s) => !has.has(s));
}

/** Up to `per` suggestions for each missing slot (only slots with something good to offer). */
export function finishTheLook(outfit: Item[], pool: Item[], season: Season = seasonNow(), per = 3) {
  const inOutfit = new Set(outfit.map((i) => i.id));
  const formal = outfit.map((i) => FORMAL[i.formality ?? ""]).filter((x) => x !== undefined);
  const level = formal.length ? formal.reduce((a, b) => a + b, 0) / formal.length : null;
  const out: { slot: Slot; label: string; picks: Suggestion[] }[] = [];
  for (const slot of missingSlots(outfit)) {
    const picks = pool
      .filter((i) => i.category === slot && !inOutfit.has(i.id) && available(i))
      .map((item) => {
        const { score: cs, why } = colourScore(item, outfit);
        let score = cs;
        const f = FORMAL[item.formality ?? ""];
        if (level !== null && f !== undefined) score -= Math.abs(f - level) * 0.8; // a trainer with a formal look scores low
        if (item.seasons?.length && !item.seasons.includes(season)) score -= 1.5;
        if (item.favorite) score += 0.3;
        return { item, why, score };
      })
      .filter((s) => s.score > 0.5)
      .sort((a, b) => b.score - a.score || (b.item.wear_count ?? 0) - (a.item.wear_count ?? 0))
      .slice(0, per);
    if (picks.length) out.push({ slot, label: SLOTS.find((s) => s.id === slot)!.label, picks });
  }
  return out;
}
