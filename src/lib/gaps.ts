import { coloursFromName } from "./colourNames.ts";
import { colourScore, FORMAL, isNeutral } from "./finishLook.ts";
import type { Item } from "./types.ts";

// Closet gaps: not "you already have this", but what's missing. For each kind of piece and colour
// you don't own yet, how many of your clothes it would go with. "A camel bag would go with 23 of
// your pieces." Also a count of what's out of balance (lots of tops, few bottoms) and a missing
// dressy level (nothing formal to wear on your feet). Simple colour rules, no AI.

export type Gap = { kind: string; category: string; colour: string; hex: string; goesWith: Item[]; score: number; why: string };
export type Balance = { text: string; category: string };

// whose closet it is: Me → body shape (Women / Men), or worked out from the clothes in it
export type Wardrobe = "women" | "men";
/** "men" or "women": the setting when there is one, otherwise a guess from the clothes. */
export function wardrobeOf(closet: Pick<Item, "category" | "name">[], body: "women" | "men" | ""): Wardrobe {
  if (body) return body;
  const feminine = /\b(dress|skirt|abaya|hijab|shayla|khimar|niqab|blouse|heels?|handbag|clutch|kaftan|jalabiya|earrings?|necklace|bra|leggings)\b/i;
  return closet.some((i) => i.category === "dress" || feminine.test(i.name)) ? "women" : "men";
}

const MEN: Record<string, string[]> = {
  bottom: ["black", "navy", "denim", "beige", "grey", "olive", "charcoal"],
  top: ["white", "black", "navy", "grey", "light blue", "olive", "beige"],
  shoes: ["black", "white", "brown", "tan"],
  outerwear: ["navy", "black", "camel", "olive", "grey"],
  // bags, jewellery and scarves only if you already wear them (see below)
  bag: ["black", "brown"],
  jewelry: ["silver", "black"],
  accessory: ["black", "brown", "navy"],
};
const OPTIONAL_FOR_MEN = new Set(["bag", "jewelry", "accessory"]);
const CANDIDATES: Record<string, string[]> = {
  bottom: ["black", "navy", "denim", "beige", "white", "olive", "grey"],
  top: ["white", "black", "cream", "navy", "blush", "sage", "grey"],
  shoes: ["black", "white", "tan", "nude", "gold"],
  bag: ["black", "camel", "tan", "cream", "burgundy"],
  outerwear: ["camel", "black", "navy", "denim", "olive"],
  accessory: ["black", "cream", "nude", "navy", "dusty pink", "grey"],
  jewelry: ["gold", "silver"],
};
const NAME: Record<string, string> = {
  bottom: "bottoms", top: "tops", shoes: "shoes", bag: "bags", outerwear: "jackets", accessory: "scarves or hijabs", jewelry: "jewellery",
};
const NAME_MEN: Record<string, string> = { ...NAME, bottom: "trousers", accessory: "belts or caps", jewelry: "watches" };
/** "Black trousers or a skirt", "A camel bag", "Tan shoes", "Gold jewellery" */
const kindName = (cat: string, colour: string, w: Wardrobe) => {
  const c = colour[0].toUpperCase() + colour.slice(1);
  const a = /^[aeiou]/i.test(colour) ? "An" : "A";
  switch (cat) {
    case "bottom": return w === "men" ? `${c} trousers` : `${c} trousers or a skirt`;
    case "top": return w === "men" ? `${a} ${colour} shirt or tee` : `${a} ${colour} top`;
    case "shoes": return `${c} shoes`;
    case "jewelry": return w === "men" ? `${a} ${colour} watch or bracelet` : `${c} jewellery`;
    case "accessory": return w === "men" ? `${a} ${colour} belt or cap` : `${a} ${colour} scarf or hijab`;
    case "outerwear": return `${a} ${colour} jacket`;
    default: return `${a} ${colour} ${cat}`;
  }
};
// what each kind of piece is worn with
const WITH: Record<string, string[]> = {
  bottom: ["top"], top: ["bottom"], shoes: ["top", "bottom", "dress"], bag: ["top", "bottom", "dress"],
  outerwear: ["top", "dress"], accessory: ["top", "dress"], jewelry: ["top", "dress"],
};

/** Same family of colour? ("navy blue" and "navy" are the same; "navy" and "blue" aren't.) */
function sameColour(a: Pick<Item, "color" | "color_hex">, hex: string) {
  const c = coloursFromName(a.color)?.[0] ?? a.color_hex;
  if (!c) return false;
  const d = [1, 3, 5].reduce((s, k) => s + Math.abs(parseInt(c.slice(k, k + 2), 16) - parseInt(hex.slice(k, k + 2), 16)), 0);
  return d < 90;
}

export function closetGaps(closet: Item[], limit = 5, body: "women" | "men" | "" = ""): { gaps: Gap[]; balance: Balance[] } {
  const mine = closet.filter((i) => !i.leaving);
  const by = (cat: string) => mine.filter((i) => i.category === cat);
  const w = wardrobeOf(mine, body);
  const balance = balanceOf(by, w);
  const short = new Set(balance.map((b) => b.category));
  const gaps: Gap[] = [];
  for (const [cat, colours] of Object.entries(w === "men" ? MEN : CANDIDATES)) {
    const owned = by(cat);
    if (w === "men" && OPTIONAL_FOR_MEN.has(cat) && !owned.length) continue; // no bag suggestions for someone who doesn't carry one
    const partners = WITH[cat].flatMap(by);
    if (partners.length < 2) continue;
    for (const colour of colours) {
      const hex = coloursFromName(colour)?.[0];
      if (!hex || owned.some((o) => sameColour(o, hex))) continue; // you have one already
      const probe = { color: colour, color_hex: hex };
      const goesWith = partners.filter((p) => colourScore(probe, [p]).score >= 2 || (isNeutral(probe) && !isNeutral(p)));
      if (goesWith.length < 2) continue;
      // pieces with nothing of this kind to go with them count double: that's a real gap
      const lonely = goesWith.filter((p) => !owned.some((o) => colourScore(o, [p]).score >= 2)).length;
      const score = goesWith.length + lonely + (owned.length === 0 ? 4 : 0) + (short.has(cat) ? 8 : 0);
      gaps.push({
        kind: kindName(cat, colour, w), category: cat, colour, hex, goesWith, score,
        why: owned.length === 0 ? `You don't have any ${(w === "men" ? NAME_MEN : NAME)[cat]} yet.` : lonely >= 2 ? `${lonely} of them have nothing like it to go with them now.` : "",
      });
    }
  }
  // the best per kind of piece first, so the list isn't five bags
  gaps.sort((a, b) => b.score - a.score);
  const picked: Gap[] = [], perCat = new Map<string, number>();
  for (const g of gaps) {
    if ((perCat.get(g.category) ?? 0) >= 2) continue;
    picked.push(g); perCat.set(g.category, (perCat.get(g.category) ?? 0) + 1);
    if (picked.length >= limit) break;
  }
  return { gaps: picked, balance };
}

function balanceOf(by: (cat: string) => Item[], w: Wardrobe): Balance[] {
  const balance: Balance[] = [];
  const tops = by("top").length, bottoms = by("bottom").length, dresses = by("dress").length;
  if (tops >= 6 && bottoms * 3 < tops) balance.push({ category: "bottom", text: `You have ${tops} tops but ${bottoms === 0 ? "no" : `only ${bottoms}`} bottom${bottoms === 1 ? "" : "s"}. Every new bottom that goes with them makes up to ${tops} new outfits.` });
  if (bottoms >= 5 && tops * 2 < bottoms) balance.push({ category: "top", text: `You have ${bottoms} bottoms but only ${tops} top${tops === 1 ? "" : "s"}. A few more tops would get more out of them.` });
  const levels = (cat: string) => new Set(by(cat).map((i) => FORMAL[i.formality ?? ""]).filter((x) => x !== undefined));
  const clothes = new Set([...by("top"), ...by("bottom"), ...by("dress")].map((i) => FORMAL[i.formality ?? ""]).filter((x) => x !== undefined));
  if (clothes.has(3) && by("shoes").length && !levels("shoes").has(3) && !levels("shoes").has(2))
    balance.push({ category: "shoes", text: "You have dressy clothes, but no dressy shoes to wear with them." });
  if (clothes.has(0) || clothes.has(1)) {
    if (by("shoes").length && !levels("shoes").has(0) && !levels("shoes").has(1)) balance.push({ category: "shoes", text: `All your shoes are dressy. Something easy, like ${w === "men" ? "trainers or loafers" : "trainers or flats"}, would go with your everyday clothes.` });
  }
  if (dresses + tops >= 8 && by("outerwear").length === 0) balance.push({ category: "outerwear", text: "You don't have a jacket or coat yet, for cooler evenings or air-conditioned offices." });
  return balance;
}
