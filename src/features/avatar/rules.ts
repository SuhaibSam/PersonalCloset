// How an outfit is put together on the invisible mannequin: which pieces form the
// outfit, in what order they're layered, and where each picture goes.
// Clothes photos are "ghost mannequin" shots (worn 3D shape, front view), so a
// shirt's shoulders, a waistband and a hem can be lined up directly.

import type { Item } from "@/lib/types";
import { COLLAR, CX, HEM, LEG, S, SHOULDER, WAIST, WAISTBAND, type OutfitAvatarOptions } from "./config";
import type { Measure } from "./measure";

export type Slot =
  | "top" | "inner" | "outer" | "bottoms" | "tights" | "dress" | "robe"
  | "shoes" | "socks" | "hat" | "hijab" | "glasses" | "earrings" | "necklace" | "scarf" | "tie" | "belt"
  | "watch" | "bracelet" | "ring" | "gloves" | "handbag" | "shoulderbag" | "backpack" | "other";

export type Rect = { x: number; y: number; w: number; h: number };

export type Draw = {
  item: Item;
  slot: Slot;
  z: number;
  rect: Rect; // where the whole picture is drawn
  clipRect?: Rect; // only show this part (body of an under-layer)
  clipPath?: string; // only show inside this SVG path (a tucked-in top)
  flip?: boolean; // mirror horizontally (shoes all point the same way)
};

/** Accessories shown as tiles beside the outfit (like "shop the look"). */
export type Tile = { item: Item; big: boolean };

export type Look = { draws: Draw[]; tiles: Tile[]; notes: string[]; hasTopAndBottom: boolean; canTuck: boolean; bounds: { y0: number; y1: number } };

const words = (item: Item) => [item.name, ...(item.tags ?? []), item.ai_description ?? ""].join(" ").toLowerCase();
const INNER = /\b(t-?shirt|tee|tank|vest|camisole|cami|undershirt|singlet)\b/;
// Worn over the waistband, never tucked in.
const NO_TUCK = /\b(hoodies?|hooded|sweatshirts?|sweaters?|jumpers?|pullovers?|cardigans?|fleece|jackets?|blazers?|coats?|overshirts?|shackets?|gilets?|kurtas?|tunics?|ponchos?|kaftans?)\b/;
const tuckable = (it: Item) => !NO_TUCK.test([it.name, ...(it.tags ?? [])].join(" ").toLowerCase());

/** Which part of the outfit an item is. */
export function slotOf(item: Item): Slot {
  const n = item.name.toLowerCase();
  const t = (re: RegExp) => re.test(words(item));
  switch (item.category) {
    case "top": return "top";
    case "outerwear": return "outer";
    case "bottom": return /tights|stockings|leggings/.test(n) ? "tights" : "bottoms";
    case "dress": return t(/\b(abaya|kandura|dishdasha|jalabiya|jilbab|kaftan|thobe|thawb)\b/) ? "robe" : "dress";
    case "shoes": return /\bsocks?\b/.test(n) ? "socks" : "shoes";
    case "jewelry":
      if (/watch/.test(n)) return "watch";
      if (/earring|\bstuds?\b|hoops?\b/.test(n)) return "earrings";
      if (/\brings?\b|\bband\b/.test(n)) return "ring";
      if (/bracelet|bangle|cuff\b|anklet/.test(n)) return "bracelet";
      if (/necklace|chain|pendant|choker|locket/.test(n)) return "necklace";
      return "other";
    case "bag":
      if (/backpack|rucksack/.test(n)) return "backpack";
      if (/cross-?body|sling|messenger|shoulder|tote|satchel|hobo/.test(n)) return "shoulderbag";
      return "handbag";
    case "accessory":
      if (/hijab|head ?scarf|shayla|khimar|niqab|turban|al-?amira|underscarf/.test(n)) return "hijab";
      if (/\bcap\b|hat\b|beanie|beret|fedora|bucket|visor|ghutra|shemagh|kufi|taqiyah/.test(n)) return "hat";
      if (/sunglass|glasses|eyewear|spectacles/.test(n)) return "glasses";
      if (/\bbelt\b/.test(n)) return "belt";
      if (/\btie\b|bow ?tie|necktie/.test(n)) return "tie";
      if (/glove|mitten/.test(n)) return "gloves";
      if (/scarf|shawl|pashmina|stole|dupatta|snood/.test(n)) return "scarf";
      if (/\bsocks?\b/.test(n)) return "socks";
      if (/tights|stockings/.test(n)) return "tights";
      if (/watch/.test(n)) return "watch";
      return "other";
    default: return "other";
  }
}

/** Scale so `measured` px becomes `target` units, pin image point onto SVG point. */
function place(m: Measure, target: number, measured: number, img: { x: number; y: number }, at: { x: number; y: number }): Rect {
  const s = target / Math.max(1, measured);
  return { x: at.x - img.x * s, y: at.y - img.y * s, w: m.w * s, h: m.h * s };
}
/** Where the item itself (not the transparent margin) ends up. */
function itemBox(m: Measure, r: Rect) {
  const s = r.w / m.w;
  return { x0: r.x + m.box.x0 * s, y0: r.y + m.box.y0 * s, x1: r.x + m.box.x1 * s, y1: r.y + m.box.y1 * s };
}
/** Widest run across the shoulder area (seam to seam incl. sleeve caps). */
function shoulderRun(mm: Measure) {
  let best = mm.runAt(0.06);
  for (const f of [0.04, 0.08, 0.1, 0.12, 0.15]) {
    const r = mm.runAt(f);
    if (r.r - r.l > best.r - best.l) best = r;
  }
  return best;
}
const mid = (r: { l: number; r: number }) => (r.l + r.r) / 2;

/**
 * Size and position a top from its HEM (the body's width at the bottom, which works for
 * shirts, hoodies, raglan sleeves and high collars alike), and line its shoulder line up
 * with the mannequin's shoulders, wherever the hood or collar happens to be.
 */
function fitTop(mm: Measure, widthFactor: number, shoulderOffset = 0): { rect: Rect; hemW: number } {
  const hem = mm.runAt(0.94);
  const hemW = Math.max(1, hem.r - hem.l);
  // shoulder line: first row (from the top) that's nearly as wide as the hem (skips hoods and collars)
  const shoulderPx = mm.firstRowWider(hemW * 0.92) ?? mm.box.y0;
  const shoulderW = Math.max(1, mm.rowWidthAt(shoulderPx + (mm.box.y1 - mm.box.y0) * 0.03));
  // Two independent size estimates (shoulders and hem), averaged, so a baggy hem or
  // dropped shoulders can't throw the size off.
  const s = Math.sqrt(((S * widthFactor) / shoulderW) * ((S * HEM * widthFactor) / hemW));
  const rect = { x: CX - mid(hem) * s, y: SHOULDER + shoulderOffset - shoulderPx * s, w: mm.w * s, h: mm.h * s };
  return { rect, hemW };
}

export function buildLook(items: Item[], measures: Map<string, Measure>, opts: OutfitAvatarOptions): Look {
  const notes: string[] = [];
  const draws: Draw[] = [];
  const tiles: Tile[] = [];
  const by = new Map<Slot, Item[]>();
  for (const it of items) by.set(slotOf(it), [...(by.get(slotOf(it)) ?? []), it]);
  const last = (s: Slot) => by.get(s)?.at(-1);
  const all = (s: Slot, max: number) => (by.get(s) ?? []).slice(-max);
  const m = (it?: Item) => (it ? measures.get(it.id) : undefined);
  const extra = (s: Slot) => (by.get(s) ?? []).slice(0, -1); // replaced by a later piece of the same kind

  // ── tops: at most two (under-layer + top layer) ──
  const tops = all("top", 3);
  let innerTop: Item | undefined, mainTop: Item | undefined;
  if (tops.length >= 2) {
    innerTop = tops.find((t) => INNER.test(words(t))) ?? tops[0];
    mainTop = [...tops].reverse().find((t) => t !== innerTop);
    if ((by.get("top")?.length ?? 0) > 2) notes.push("Only two tops are shown at once.");
  } else mainTop = tops[0];

  const bottoms = last("bottoms");
  const dress = last("dress") ?? last("robe");
  const hijab = last("hijab");
  const anyTop = Boolean(mainTop || innerTop);
  const hems: number[] = [];

  // ── trousers / skirt first: a tucked-in top is fitted to their waistband ──
  let band: { top: number; l: number; r: number } | undefined;
  for (const s of ["tights", "bottoms"] as const) {
    const it = s === "tights" ? last("tights") : bottoms, mm = m(it);
    if (!it || !mm) continue;
    const run = mm.runAt(0.02);
    let target = S * WAISTBAND * (s === "tights" ? 0.92 : 1);
    // Long trousers: also use their length (waistband to hem ≈ waist to floor) and average,
    // so a flat-style photo (where the waistband looks wider) still comes out the right size.
    if (s === "tights" || /\b(trousers?|pants|jeans?|chinos?|joggers?|leggings|slacks|sweatpants|cargos?)\b/i.test(it.name)) {
      const sw = target / Math.max(1, run.r - run.l);
      const sl = (S * LEG) / Math.max(1, mm.box.y1 - mm.box.y0);
      target = Math.sqrt(sw * sl) * (run.r - run.l);
    }
    const rect = place(mm, target, run.r - run.l, { x: mid(run), y: mm.box.y0 }, { x: CX, y: WAIST - 4 });
    draws.push({ item: it, slot: s, z: s === "tights" ? 18 : 25, rect });
    if (s === "bottoms") band = { top: itemBox(mm, rect).y0, l: rect.x + run.l * (rect.w / mm.w), r: rect.x + run.r * (rect.w / mm.w) };
    hems.push(itemBox(mm, rect).y1);
  }


  const canTuck = Boolean(bottoms) && [mainTop, innerTop].some((t) => t && tuckable(t));
  const tucked = Boolean(opts.tucked) && canTuck && Boolean(band);
  if (opts.tucked && bottoms && anyTop && !canTuck) notes.push("Hoodies, sweaters and jackets are worn untucked.");

  const addTop = (it: Item | undefined, slot: "top" | "inner") => {
    const mm = m(it); if (!it || !mm) return;
    const { rect } = fitTop(mm, slot === "inner" ? 0.95 : 1, slot === "inner" ? 4 : 0);
    const tuck = tucked && tuckable(it) ? band : undefined;
    let clipRect: Rect | undefined, clipPath: string | undefined;
    if (slot === "inner" && mainTop) {
      // an under-layer only shows at the collar and hem, never its sleeves
      const body = { x: CX - S * 0.4, w: S * 0.8 };
      clipRect = { x: body.x, y: -1000, w: body.w, h: tuck ? 1000 + tuck.top + (tuck.r - tuck.l) * 0.12 : 3000 };
    } else if (tuck) {
      clipPath = tuckPath(mm, rect, tuck);
    }
    // Tucked: drawn just above the trousers, so it fills the waistband opening and
    // its lower edge reads as going in under the waistband.
    draws.push({ item: it, slot, z: tuck ? (slot === "inner" ? 25.4 : 25.6) : (slot === "inner" ? 28 : 30), rect, clipRect, clipPath });
    if (!tuck) hems.push(itemBox(mm, rect).y1);
  };
  addTop(innerTop, "inner");
  addTop(mainTop, "top");

  const outer = last("outer"), om = m(outer);
  if (outer && om) {
    const { rect } = fitTop(om, 1.08, -4);
    draws.push({ item: outer, slot: "outer", z: 45, rect });
    hems.push(itemBox(om, rect).y1);
  }

  if (dress && m(dress)) {
    const mm = m(dress)!;
    const run = shoulderRun(mm);
    const rect = place(mm, S, run.r - run.l, { x: mid(run), y: mm.box.y0 }, { x: CX, y: COLLAR });
    draws.push({ item: dress, slot: slotOf(dress), z: 35, rect });
    hems.push(itemBox(mm, rect).y1);
    if (by.get("dress")?.length && by.get("robe")?.length) notes.push("Only one dress or abaya is shown at once.");
  }

  // ── shoes: under the lowest hem, all pointing left ──
  const shoes = last("shoes"), sm = m(shoes);
  const lowest = hems.length ? Math.max(...hems) : COLLAR + S * 2.6;
  if (shoes && sm) {
    const bw = sm.box.x1 - sm.box.x0, bh = sm.box.y1 - sm.box.y0;
    const s = Math.min((S * 0.95) / bw, (S * 0.42) / bh);
    const w = bw * s, h = bh * s;
    const rect = place(sm, w, bw, { x: (sm.box.x0 + sm.box.x1) / 2, y: sm.box.y0 }, { x: CX, y: lowest - h * 0.12 });
    draws.push({ item: shoes, slot: "shoes", z: 50, rect, flip: shoes.facing === "right" });
  }
  const socks = last("socks");
  if (socks) {
    if (shoes) notes.push("Socks are hidden inside the shoes.");
    else tiles.push({ item: socks, big: false });
  }

  // ── head (on the invisible head) ──
  const hm = m(hijab);
  if (hijab && hm) {
    const rect = place(hm, S * 0.98, hm.box.x1 - hm.box.x0, { x: (hm.box.x0 + hm.box.x1) / 2, y: hm.box.y1 }, { x: CX, y: COLLAR + S * 0.38 });
    draws.push({ item: hijab, slot: "hijab", z: 58, rect });
  }
  const hat = last("hat"), hatm = m(hat);
  if (hat && hatm) {
    const rect = place(hatm, S * (hijab ? 0.56 : 0.5), hatm.box.x1 - hatm.box.x0, { x: (hatm.box.x0 + hatm.box.x1) / 2, y: hatm.box.y1 }, { x: CX, y: COLLAR - S * 0.42 });
    draws.push({ item: hat, slot: "hat", z: 62, rect });
  }

  // ── at the collar ──
  const necklaces = all("necklace", 3);
  if (hijab && necklaces.length) notes.push("Necklaces are under the hijab.");
  necklaces.forEach((it, k) => {
    const mm = m(it); if (!mm) return;
    if (hijab || (!anyTop && !dress)) { tiles.push({ item: it, big: false }); return; }
    draws.push({ item: it, slot: "necklace", z: 55 + k * 0.1, rect: place(mm, S * (0.36 + 0.08 * k), mm.box.x1 - mm.box.x0, { x: (mm.box.x0 + mm.box.x1) / 2, y: mm.box.y0 }, { x: CX, y: COLLAR + 6 + k * 14 }) });
  });
  const scarf = last("scarf"), scm = m(scarf);
  if (scarf && scm) draws.push({ item: scarf, slot: "scarf", z: 52, rect: place(scm, S * 0.72, scm.box.x1 - scm.box.x0, { x: (scm.box.x0 + scm.box.x1) / 2, y: scm.box.y0 }, { x: CX, y: COLLAR - S * 0.05 }) });
  const tie = last("tie"), tm = m(tie);
  if (tie && tm && anyTop) draws.push({ item: tie, slot: "tie", z: 38, rect: place(tm, S * 0.17, tm.box.x1 - tm.box.x0, { x: (tm.box.x0 + tm.box.x1) / 2, y: tm.box.y0 }, { x: CX, y: COLLAR + S * 0.04 }) });
  else if (tie) tiles.push({ item: tie, big: false });

  // ── belt: on the waistband when it can be seen, otherwise beside the outfit ──
  const belt = last("belt"), bm = m(belt);
  if (belt && bm) {
    if (bottoms && (!anyTop || tucked)) {
      draws.push({ item: belt, slot: "belt", z: 27, rect: place(bm, S * 0.8, bm.box.x1 - bm.box.x0, { x: (bm.box.x0 + bm.box.x1) / 2, y: (bm.box.y0 + bm.box.y1) / 2 }, { x: CX, y: WAIST + S * 0.03 }) });
    } else tiles.push({ item: belt, big: false });
  }

  // ── everything else as tiles beside the outfit ──
  const tileOrder: Slot[] = ["earrings", "glasses", "watch", "bracelet", "ring", "gloves", "handbag", "shoulderbag", "backpack", "other"];
  if (hijab && by.get("earrings")?.length) notes.push("Earrings are hidden under the hijab.");
  for (const s of tileOrder) for (const it of by.get(s) ?? []) tiles.push({ item: it, big: s === "handbag" || s === "shoulderbag" || s === "backpack" });

  // pieces replaced by a later one of the same kind
  for (const s of ["bottoms", "outer", "shoes", "hat", "hijab", "scarf", "belt", "dress", "robe"] as Slot[]) {
    if (extra(s).length) notes.push(`Showing the last ${s === "robe" ? "abaya" : s === "bottoms" ? "trousers or skirt" : s} you added.`);
  }

  // vertical extent of the outfit, for framing
  let y0 = Infinity, y1 = -Infinity;
  for (const d of draws) {
    const mm = m(d.item); if (!mm) continue;
    const b = itemBox(mm, d.rect);
    y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1);
  }
  if (!isFinite(y0)) { y0 = COLLAR - 40; y1 = COLLAR + S * 2; }

  return { draws, tiles, notes: [...new Set(notes)], hasTopAndBottom: anyTop && Boolean(bottoms), canTuck, bounds: { y0, y1 } };
}

/**
 * The part of a top that stays visible when it's tucked in: everything above the front
 * edge of the waistband (a shallow curve, lowest in the middle, like the front of a
 * worn waistband), plus the sleeves, which hang beside the body and aren't tucked.
 */
function tuckPath(mm: Measure, rect: Rect, band: { top: number; l: number; r: number }) {
  const s = rect.w / mm.w;
  // the body (without sleeves): narrowest centre run across the lower half of the top
  let body = mm.runAt(0.94);
  for (const f of [0.6, 0.7, 0.8, 0.9]) {
    const r = mm.runAt(f);
    if (r.r - r.l < body.r - body.l) body = r;
  }
  const bl = rect.x + body.l * s - 2, br = rect.x + body.r * s + 2;
  const y = band.top + 2; // waistband edge at the sides
  const dip = (band.r - band.l) * 0.12; // how far the front edge sits below the back of the waistband, in the middle
  const L = Math.min(band.l, bl), R = Math.max(band.r, br);
  const f = (n: number) => n.toFixed(1);
  return [
    `M-2000,-2000 H3000 V${f(y)} H${f(R)} L${f(band.r)},${f(y)} Q${f(CX)},${f(y + dip * 2)} ${f(band.l)},${f(y)} L${f(L)},${f(y)} H-2000 Z`,
    `M-2000,${f(y)} H${f(bl)} V4000 H-2000 Z`, // left sleeve
    `M${f(br)},${f(y)} H3000 V4000 H${f(br)} Z`, // right sleeve
  ].join(" ");
}
