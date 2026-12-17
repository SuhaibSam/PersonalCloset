import { coloursFromName } from "./colourNames.ts";
import type { Item } from "./types.ts";

// Search in plain words: "green dress for a wedding", "something warm and black", "white sneakers",
// "summer tops I haven't worn". Words are read as a kind of piece, a colour, a season, how dressy,
// or a state (favourite, not worn, clean); anything else is looked for in the name, brand, fabric,
// tags and notes. Works on the phone, offline, no AI.

export type Parsed = {
  categories: string[];
  colours: { word: string; hex: string }[];
  seasons: string[];
  formality: string[];
  warm: boolean;
  states: ("favourite" | "unworn" | "clean" | "stored" | "fixing")[];
  words: string[];
  labels: string[]; // what we understood, for the "Looking for" chips
};

const CATS: [RegExp, string, string][] = [
  [/^(dress|dresses|gown|gowns|abaya|abayas|kaftan|kaftans|jumpsuit|jumpsuits|jalabiya|maxi)$/, "dress", "Dresses"],
  [/^(top|tops|shirt|shirts|tee|tees|t-?shirts?|blouse|blouses|sweater|sweaters|jumper|jumpers|hoodie|hoodies|cardigan|cardigans|tunic|tunics|polo|polos|kurta|kurtas)$/, "top", "Tops"],
  [/^(bottom|bottoms|trousers|pants|jeans|skirt|skirts|shorts|leggings|joggers|culottes)$/, "bottom", "Bottoms"],
  [/^(jacket|jackets|coat|coats|blazer|blazers|outerwear|parka|trench|gilet)$/, "outerwear", "Jackets and coats"],
  [/^(shoe|shoes|heels|sneakers|trainers|boots|sandals|flats|loafers|slippers|mules|pumps)$/, "shoes", "Shoes"],
  [/^(bag|bags|handbag|handbags|tote|totes|clutch|clutches|purse|purses|backpack|wallet|wallets)$/, "bag", "Bags"],
  [/^(ring|rings|necklace|necklaces|earring|earrings|bracelet|bracelets|watch|watches|jewellery|jewelry|bangle|bangles)$/, "jewelry", "Jewellery"],
  [/^(hijab|hijabs|scarf|scarves|shayla|shaylas|belt|belts|hat|hats|cap|caps|sunglasses|accessory|accessories)$/, "accessory", "Accessories"],
];
const FORMAL: [RegExp, string[], string][] = [
  [/^(wedding|weddings|party|parties|formal|eid|gala|dinner|engagement|nikah|reception|fancy|dressy|elegant)$/, ["formal", "smart casual"], "Dressy"],
  [/^(work|office|meeting|meetings|interview|smart|business)$/, ["smart casual", "formal"], "Smart"],
  [/^(gym|sport|sports|workout|running|training|yoga|hike|hiking)$/, ["sport"], "Sport"],
  [/^(home|lounge|lounging|sleep|pyjama|pyjamas|comfy|cosy|cozy)$/, ["lounge", "casual"], "Comfy"],
  [/^(casual|everyday|weekend|errands|relaxed)$/, ["casual"], "Casual"],
];
const SEASONS: Record<string, string> = { summer: "summer", summery: "summer", winter: "winter", wintery: "winter", spring: "spring", autumn: "autumn", fall: "autumn" };
const WARM = /^(warm|warmer|cold|chilly|cosy|cozy|thick|wool|woollen|knit|knitted)$/;
const LIGHT = /^(light|breezy|cool|hot|thin)$/;
const STOP = new Set(["a", "an", "the", "for", "to", "and", "or", "with", "something", "anything", "some", "my", "me", "i", "in", "on", "of", "that", "is", "are", "go", "goes", "wear", "worn", "outfit", "piece", "pieces", "clothes", "show", "find", "what", "which", "like", "please", "colour", "color", "coloured", "colored", "haven't", "havent", "have", "not", "never", "dont", "don't", "isn't", "was"]);
const NOT_COLOUR = new Set(["linen", "snow", "wheat", "peru", "tomato", "bisque", "moccasin", "dress"]); // fabric and other words the browser also knows as colours
const MODS = new Set(["light", "dark", "pale", "deep", "bright", "pastel", "soft", "dusty", "muted"]);

export function parseSearch(text: string): Parsed {
  const p: Parsed = { categories: [], colours: [], seasons: [], formality: [], warm: false, states: [], words: [], labels: [] };
  const lower = text.toLowerCase();
  if (/\b(never|haven'?t|not|un)[ -]?worn\b|\bnever wear\b|\bdon'?t wear\b/.test(lower)) { p.states.push("unworn"); p.labels.push("Not worn lately"); }
  if (/\b(fav(ou?rite)?s?|loved?)\b/.test(lower)) { p.states.push("favourite"); p.labels.push("Favourites"); }
  if (/\bclean\b/.test(lower)) { p.states.push("clean"); p.labels.push("Not in the wash"); }
  if (/\b(in storage|stored|put away)\b/.test(lower)) { p.states.push("stored"); p.labels.push("In storage"); }
  if (/\b(being fixed|at the tailor|needs fixing|repairs?)\b/.test(lower)) { p.states.push("fixing"); p.labels.push("Being fixed"); }

  const tokens = lower.replace(/[^a-z0-9'\- ]+/g, " ").split(/\s+/).filter(Boolean);
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (/^(fav|fave|faves|favourite|favourites|favorite|favorites|loved|love|clean|storage|stored|fixed|fixing|tailor|repair|repairs|worn|never|un-?worn|lately)$/.test(t)) continue;
    const cat = CATS.find(([re]) => re.test(t));
    if (cat) { if (!p.categories.includes(cat[1])) { p.categories.push(cat[1]); p.labels.push(cat[2]); } continue; }
    const f = FORMAL.find(([re]) => re.test(t));
    if (f) { f[1].forEach((x) => !p.formality.includes(x) && p.formality.push(x)); if (!p.labels.includes(f[2])) p.labels.push(f[2]); continue; }
    if (SEASONS[t]) { if (!p.seasons.includes(SEASONS[t])) { p.seasons.push(SEASONS[t]); p.labels.push(SEASONS[t][0].toUpperCase() + SEASONS[t].slice(1)); } continue; }
    // a colour, maybe with "light"/"dark" in front ("dark green") or two words ("rose gold")
    const two = k + 1 < tokens.length ? `${t} ${tokens[k + 1]}` : "";
    const known = (w: string) => !STOP.has(w) && !NOT_COLOUR.has(w) && !/^\d/.test(w) && (coloursFromName(w)?.length ?? 0) > 0 && !CATS.some(([re]) => re.test(w));
    if (two && !STOP.has(t) && (MODS.has(t) || known(two)) && known(tokens[k + 1]) && coloursFromName(two)) {
      p.colours.push({ word: two, hex: coloursFromName(two)![0] }); p.labels.push(two[0].toUpperCase() + two.slice(1)); k++; continue;
    }
    if (WARM.test(t)) { p.warm = true; p.labels.push("Warm"); continue; }
    if (LIGHT.test(t) && !(k + 1 < tokens.length && known(tokens[k + 1]))) { p.seasons.push("summer"); p.labels.push("Light"); continue; }
    if (known(t) && !MODS.has(t)) { p.colours.push({ word: t, hex: coloursFromName(t)![0] }); p.labels.push(t[0].toUpperCase() + t.slice(1)); continue; }
    if (STOP.has(t) || t.length < 2) continue;
    p.words.push(t);
  }
  return p;
}

const hexDist = (a: string, b: string) => [1, 3, 5].reduce((s, k) => s + (parseInt(a.slice(k, k + 2), 16) - parseInt(b.slice(k, k + 2), 16)) ** 2, 0) ** 0.5;
const WARM_FABRIC = /wool|cashmere|knit|fleece|velvet|corduroy|tweed|down|puffer|teddy|sherpa|flannel/i;

function colourMatches(i: Item, c: { word: string; hex: string }) {
  if (i.color && i.color.toLowerCase().includes(c.word)) return true;
  const mine = coloursFromName(i.color) ?? (i.color_hex ? [i.color_hex] : []);
  return mine.some((h) => hexDist(h, c.hex) < 60);
}

/** The pieces that match, best first. With no structure in the words, it's a plain text search. */
export function searchItems(items: Item[], text: string): Item[] {
  const q = parseSearch(text);
  if (!text.trim()) return items;
  const hay = (i: Item) => [i.name, i.color, i.brand, i.material, i.pattern, i.size, ...(i.tags ?? []), i.notes].join(" ").toLowerCase();
  const scored: { i: Item; s: number; hits: number }[] = [];
  for (const i of items) {
    if (q.categories.length && !q.categories.includes(i.category)) continue;
    if (q.colours.length && !q.colours.some((c) => colourMatches(i, c))) continue;
    if (q.seasons.length && i.seasons.length && !q.seasons.some((s) => i.seasons.includes(s))) continue;
    if (q.formality.length && i.formality && !q.formality.includes(i.formality)) continue;
    if (q.warm && !(i.seasons.includes("winter") || i.seasons.includes("autumn") || WARM_FABRIC.test(`${i.material ?? ""} ${i.name}`) || i.category === "outerwear")) continue;
    if (q.states.includes("favourite") && !i.favorite) continue;
    if (q.states.includes("clean") && i.in_wash_since) continue;
    if (q.states.includes("stored") && !i.stored_at) continue;
    if (q.states.includes("fixing") && !i.repair_since) continue;
    if (q.states.includes("unworn") && i.last_worn && Date.now() - Date.parse(`${i.last_worn}T12:00:00`) < 90 * 864e5) continue;
    const h = hay(i);
    const hits = q.words.filter((w) => h.includes(w) || (w.length > 3 && h.includes(w.replace(/e?s$/, "")))).length;
    // plain words must match when nothing else was understood; otherwise they just rank
    if (q.words.length && !hits && q.labels.length === 0) continue;
    let s = hits * 2;
    if (q.formality.length && i.formality === q.formality[0]) s += 1;
    if (i.name.toLowerCase().includes(text.trim().toLowerCase())) s += 3;
    scored.push({ i, s, hits });
  }
  // "linen trousers": if some trousers are linen, just those; if none are, all the trousers
  const narrowed = q.words.length && scored.some((x) => x.hits) ? scored.filter((x) => x.hits) : scored;
  return narrowed.sort((a, b) => b.s - a.s).map((x) => x.i);
}
