// How an outfit is put together on the invisible mannequin: which pieces form the
// outfit, in what order they're layered, and where each picture goes.
// Clothes photos are "ghost mannequin" shots (worn 3D shape, front view), so a
// shirt's shoulders, a waistband and a hem can be lined up directly.

import type { HemFit, HijabFit, Item } from "@/lib/types";
import { DUPATTA } from "@/lib/drape";
import { COLLAR, CX, DEFAULT_SHAPE, S, SHOULDER, type MannequinShape, type OutfitAvatarOptions } from "./config";

// The wearer's proportions (set at the start of buildLook; everything here runs in one go).
let WAIST = COLLAR + S * DEFAULT_SHAPE.torso;
let HEM = DEFAULT_SHAPE.hem;
let WAISTBAND = DEFAULT_SHAPE.waistband;
let LEG = DEFAULT_SHAPE.leg;
import type { Measure } from "./measure";

export type Slot =
  | "top" | "inner" | "outer" | "bottoms" | "tights" | "dress" | "robe"
  | "shoes" | "socks" | "hat" | "hijab" | "glasses" | "earrings" | "necklace" | "scarf" | "dupatta" | "tie" | "belt"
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
      if (DUPATTA.test(n)) return "dupatta";
      if (/scarf|snood/.test(n)) return "scarf";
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
/**
 * A hijab sits on the invisible head: the chin of its face opening at the neck, just above
 * the collar, sized by the width of the head, so the drape falls over the top or dress.
 * A scarf or shayla with no face opening: its narrow head part sits on the head.
 */
function fitHijab(mm: Measure, fit?: HijabFit, under = 0): { rect: Rect; clipPath?: string } {
  const H = mm.box.y1 - mm.box.y0;
  const FACE = S * 0.3; // width of the face showing through the opening
  const HEAD = S * 0.46; // head with the fabric around it (no opening to measure)
  const CHIN = COLLAR - S * 0.08; // the chin, a neck's length above the collar
  const oval = (rect: Rect, cx: number, top: number, bottom: number) => {
    const fh = bottom - top, fw = fh * 0.72, fy = (top + bottom) / 2;
    return `M${rect.x - 5} ${rect.y - 5}H${rect.x + rect.w + 5}V${rect.y + rect.h + 5}H${rect.x - 5}Z ` +
      `M${cx - fw / 2} ${fy}a${fw / 2} ${fh / 2} 0 1 0 ${fw} 0a${fw / 2} ${fh / 2} 0 1 0 ${-fw} 0Z`;
  };

  // The face opening: rows near the top where the middle is empty (or white) but there's
  // fabric on both sides. Tried see-through first, then counting white as empty.
  const face = (dark: boolean) => {
    const cx = (mm.box.x0 + mm.box.x1) / 2;
    let top = -1, bottom = -1, hole = 0, mid = cx;
    for (let i = 0; i <= 80; i++) {
      const y = mm.box.y0 + (H * 0.6 * i) / 80;
      const runs = dark ? mm.darkRunsAt(y) : mm.runsAt(y);
      const leftOf = runs.filter((r) => r.r < cx), rightOf = runs.filter((r) => r.l > cx);
      const across = runs.some((r) => r.l <= cx && r.r >= cx);
      if (!across && leftOf.length && rightOf.length) {
        if (top < 0) top = y;
        bottom = y;
        const hl = leftOf[leftOf.length - 1].r, hr = rightOf[0].l;
        if (hr - hl > hole) { hole = hr - hl; mid = (hl + hr) / 2; }
      } else if (top >= 0) break; // the opening has ended (chin)
    }
    return top >= 0 && bottom - top > H * 0.05 ? { bottom, hole, mid } : null;
  };
  const f = face(false) ?? face(true);

  // ── 1. With reference points (found by AI on the picture): the hijab's shoulders go
  //       exactly on the mannequin's shoulders. No guessing from the outline.
  if (fit) {
    const lx = fit.ls[0] * mm.w, ly = fit.ls[1] * mm.h, rx = fit.rs[0] * mm.w, ry = fit.rs[1] * mm.h;
    const span = rx - lx;
    if (span > mm.w * 0.1) {
      // shoulder dent to shoulder dent = the shoulders of the clothes underneath, as drawn
      // (a little inside their tips, so they're covered), or a typical width on its own
      // (clothes with narrow or sloping shoulders, like a smocked maxi dress, get a hijab to match,
      // not a standard-size one that swamps them)
      const target = under > S * 0.5 ? Math.min(under * 0.97, S * 1.55) : S * 1.08;
      let s = target / span;
      // Real proportions win over a perfect shoulder match: from the top of the head to the
      // chin is ≈ 0.6 of the shoulder width. If the picture's head is bigger (or smaller) than
      // that, size by the head instead (the drape still lands on the shoulders, give or take).
      const headPx = fit.chin && fit.crown ? (fit.chin[1] - fit.crown[1]) * mm.h : 0;
      if (headPx > 0) {
        const r = (headPx * s) / target;
        if (r > 0.68) s = (target * 0.68) / headPx;
        else if (r < 0.5) s = (target * 0.5) / headPx;
      }
      const head = headPx ? headPx * s : null;
      if (head === null || (head > target * 0.3 && head < target * 0.85)) {
        const rect: Rect = { x: CX - ((lx + rx) / 2) * s, y: SHOULDER - S * 0.03 - ((ly + ry) / 2) * s, w: mm.w * s, h: mm.h * s };
        if (f || !fit.chin || !fit.crown) return { rect };
        // no see-through face in the picture: cut one between the crown and the chin
        const top = rect.y + fit.crown[1] * mm.h * s, bottom = rect.y + fit.chin[1] * mm.h * s;
        return { rect, clipPath: oval(rect, rect.x + fit.chin[0] * mm.w * s, top + (bottom - top) * 0.24, bottom) };
      }
    }
  }

  // ── 2. Without them (AI off or unsure): size the head by its face opening, chin above the
  //       collar, and make sure the drape reaches over the shoulders.
  let s: number, cx: number, y: number, headW = 0, anchorY: number;
  if (f) {
    s = FACE / Math.max(1, f.hole);
    cx = f.mid; y = CHIN - f.bottom * s; anchorY = CHIN;
  } else {
    let head = 0, at = mm.box.y0, end = mm.box.y0 + H * 0.5;
    for (let i = 1; i <= 50; i++) {
      const yy = mm.box.y0 + (H * 0.5 * i) / 50;
      const w = mm.rowWidthAt(yy);
      if (i > 6 && head > 0 && w > head * 1.3) { end = yy; break; } // the drape starts here
      if (w > head) { head = w; at = yy; }
    }
    s = HEAD / Math.max(1, head);
    cx = mid(mm.runAt((at - mm.box.y0) / Math.max(1, H)));
    headW = head;
    y = CHIN + S * 0.04 - end * s; anchorY = CHIN;
  }
  let rect: Rect = { x: CX - cx * s, y, w: mm.w * s, h: mm.h * s };
  const grow = (g: number) => { rect = { x: CX - (CX - rect.x) * g, y: anchorY - (anchorY - rect.y) * g, w: rect.w * g, h: rect.h * g }; s *= g; };
  const whole = (mm.box.x1 - mm.box.x0) * s;
  if (whole < S * 1.12) grow(Math.min((S * 1.12) / whole, 1.3)); // drape over the shoulders (a little)
  else if (whole > S * 2) grow((S * 2) / whole); // never giant
  // if the fabric only gets shoulder-wide lower down, lift it a little so the shoulders are covered
  {
    const need = Math.min(S * 1.05, (mm.box.x1 - mm.box.x0) * s * 0.95);
    const imgY = (ly: number) => (ly - rect.y) / s;
    if (mm.rowWidthAt(imgY(SHOULDER)) * s < need) {
      const step = Math.max(1, H / 160);
      for (let yy = Math.max(mm.box.y0, imgY(COLLAR)); yy <= mm.box.y1; yy += step) {
        if (mm.rowWidthAt(yy) * s >= need) { rect = { ...rect, y: rect.y - Math.max(0, Math.min(rect.y + yy * s - SHOULDER, S * 0.15)) }; break; }
      }
    }
  }
  if (f || !headW) return { rect };
  // no opening in the photo: cut an oval where the face would show (chin above the collar)
  const hw = headW * s, top = rect.y + mm.box.y0 * s + hw * 0.12;
  const bottom = Math.min(top + hw * 0.58 * 1.38, COLLAR - S * 0.03);
  return bottom - top < S * 0.12 ? { rect } : { rect, clipPath: oval(rect, CX, top, bottom) };
}

/**
 * A dupatta, drawn worn (see lib/drape.ts): its shoulder points go on the mannequin's shoulders,
 * as wide as the clothes underneath, like a hijab. Returns where the picture goes and the part
 * of it in front of the clothes (down to just below the V) and the part behind them (the ends
 * falling down the back, about as wide as the shoulders).
 */
function fitDupatta(mm: Measure, fit: HijabFit, under: number): { rect: Rect; front: string; back: Rect } | null {
  const lx = fit.ls[0] * mm.w, ly = fit.ls[1] * mm.h, rx = fit.rs[0] * mm.w, ry = fit.rs[1] * mm.h;
  const span = rx - lx;
  if (span < mm.w * 0.1) return null;
  const target = under > S * 0.5 ? Math.min(under * 0.97, S * 1.55) : S * 1.08;
  const s = target / span;
  const rect: Rect = { x: CX - ((lx + rx) / 2) * s, y: SHOULDER - S * 0.02 - ((ly + ry) / 2) * s, w: mm.w * s, h: mm.h * s };
  const shoulderY = rect.y + ((ly + ry) / 2) * s;
  // the V's lowest point, if found and sensible (below the shoulders, not halfway down the body)
  const vy = fit.v ? rect.y + fit.v[1] * mm.h * s : NaN;
  const ok = vy > shoulderY + target * 0.05 && vy < shoulderY + target * 0.6;
  const bottom = ok ? vy + target * 0.05 : shoulderY + target * 0.3;
  const vx = ok && fit.v ? rect.x + fit.v[0] * mm.w * s : CX;
  // In front: the V band and the fabric over the shoulders; below that the clothes are on top.
  // Across the middle the cut follows the band's own lower edge, column by column, so the whole
  // V shows however wide the band is. Where the fabric carries on downwards (an end hanging from
  // a shoulder), it stops at a line from the shoulder down to the bottom of the V.
  const L = rect.x + lx * s, R = rect.x + rx * s, side = shoulderY + target * 0.08, top = rect.y - 50;
  const f = (n: number) => n.toFixed(1);
  const lineY = (x: number) => x <= vx
    ? side + ((bottom - side) * Math.max(0, x - L)) / Math.max(1, vx - L)
    : side + ((bottom - side) * Math.max(0, R - x)) / Math.max(1, R - vx);
  const bandLimit = shoulderY + target * 0.6; // a V band ends above this; an end hanging down doesn't
  const edge: string[] = [];
  const n = 40;
  for (let i = 0; i <= n; i++) {
    const x = R - ((R - L) * i) / n; // right to left
    const e = mm.firstRunEnd((x - rect.x) / s);
    const ye = e === null ? null : rect.y + e * s;
    const y = ye !== null && ye < bandLimit ? Math.max(ye + 2, lineY(x)) : lineY(x);
    edge.push(`L${f(x)},${f(y)}`);
  }
  const front = `M${f(L - target * 0.22)},${f(top)} H${f(R + target * 0.22)} V${f(side)} L${f(R)},${f(side)} ${edge.join(" ")} L${f(L)},${f(side)} L${f(L - target * 0.22)},${f(side)} Z`;
  // the ends hang behind the back, about as wide as the shoulders: only a little shows beside
  // the body (never a cape, even if the picture spreads them wider)
  const back: Rect = { x: L - target * 0.04, y: top, w: R - L + target * 0.08, h: rect.h + 100 };
  return { rect, front, back };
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

export function buildLook(items: Item[], measures: Map<string, Measure>, opts: OutfitAvatarOptions, shape: MannequinShape = DEFAULT_SHAPE, fits: Record<string, HijabFit | null> = {}, hemFits: Record<string, HemFit | null> = {}): Look {
  WAIST = COLLAR + S * shape.torso;
  HEM = shape.hem;
  WAISTBAND = shape.waistband;
  LEG = shape.leg;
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

  // A top or dress worn over trousers, leggings or tights hides them up to its hem: legwear
  // wider than it (jeans' hips, a slim T-shirt or kurta) mustn't peek out beside it.
  // (not an abaya: worn open, what's under it shows down the front)
  const dressDraw = draws.find((d) => d.slot === "dress");
  const over = dressDraw ?? [...draws].reverse().find((d) => (d.slot === "top" || d.slot === "inner") && !d.clipPath && !(d.slot === "inner" && mainTop));
  const overMm = over && m(over.item);
  if (over && overMm && (dressDraw || !(tucked && tuckable(over.item)))) {
    // A top whose back hangs lower than its front (found once by AI): the front's hem is where the
    // legwear starts, the front is drawn over the legwear, and the back below the front's hem
    // behind it (so only the front sits on top, like when it's worn).
    const hem = !dressDraw ? hemFits[over.item.id] : null;
    const front = hem?.front?.length && draws.some((d) => d.slot === "bottoms" || d.slot === "tights")
      ? frontHemLine(hem.front, overMm, over.rect)
      : null;
    if (front) {
      const f = (v: number) => v.toFixed(1);
      const [x0, y0] = front[0], [x1, y1] = front[front.length - 1];
      const line = front.map(([x, y]) => `L${f(x)},${f(y)}`).join(" ");
      const below = `M${f(x0)},${f(y0)} ${line} L${f(x1)},4000 L${f(x0)},4000 Z`; // under the front hem, across the body
      draws.push({ item: over.item, slot: over.slot, z: 24, rect: over.rect, clipPath: below }); // the back: behind the legwear
      over.clipPath = `M-2000,-2000 H3000 V4000 H-2000 Z ${below}`; // the front: everything but that (even-odd)
    }
    for (const d of draws) {
      if (d.slot !== "bottoms" && d.slot !== "tights") continue;
      // Does the top reach down over the legwear's hips (a kurta, a tunic, a dress)? Only then are
      // the legwear's sides hidden down near the top's lowest point (a slit or a lace edge can make
      // its sides look shorter than they are). A shirt or T-shirt ends at the waist: the cut follows
      // its hem exactly, or its rounded corners cut notches out of the trousers' hips.
      const lm = m(d.item);
      const legTop = lm ? itemBox(lm, d.rect).y0 : d.rect.y;
      const legH = lm ? itemBox(lm, d.rect).y1 - legTop : d.rect.h;
      const hemY = front ? Math.max(...front.map((p) => p[1])) : itemBox(overMm, over.rect).y1;
      const long = Boolean(dressDraw) || hemY - legTop > legH * 0.5; // shirts, T-shirts, hoodies: about a third of the way down; kurtas: two thirds or more
      d.clipPath = belowHem(overMm, over.rect, long, lm ? { mm: lm, rect: d.rect } : undefined, front ?? undefined);
    }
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
  // how wide the clothes under it are across the shoulders (tip to tip), as drawn
  let under = 0;
  for (const d of draws) {
    if (!["top", "inner", "outer", "dress", "robe"].includes(d.slot)) continue;
    const dm = m(d.item); if (!dm) continue;
    const sc = d.rect.w / dm.w;
    under = Math.max(under, dm.rowWidthAt((SHOULDER + S * 0.04 - d.rect.y) / sc) * sc);
  }
  if (hijab && hm) draws.push({ item: hijab, slot: "hijab", z: 58, ...fitHijab(hm, fits[hijab.id] ?? undefined, under) });

  // ── dupatta: over both shoulders, a small V at the front, the ends down the back ──
  const dupatta = last("dupatta"), dm = m(dupatta);
  if (dupatta && dm) {
    const fit = fits[dupatta.id];
    const placed = fit ? fitDupatta(dm, fit, under) : null;
    if (placed) {
      // The same picture twice: whole, behind everything (the ends hanging down the back show
      // beside the body and arms), and its top part in front of the clothes (the V and the fabric
      // over the shoulders).
      draws.push({ item: dupatta, slot: "dupatta", z: 10, rect: placed.rect, clipRect: placed.back });
      draws.push({ item: dupatta, slot: "dupatta", z: 52, rect: placed.rect, clipPath: placed.front });
    } else {
      tiles.push({ item: dupatta, big: false });
      // checked, and it's a folded product photo: a redraw shows it worn
      if (fit === null) notes.push(`Redraw "${dupatta.name}" to see it draped on the shoulders.`);
    }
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
  for (const s of ["bottoms", "outer", "shoes", "hat", "hijab", "scarf", "dupatta", "belt", "dress", "robe"] as Slot[]) {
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

/** The top's body (without sleeves) near its hem, in image px. */
function bodyNearHem(mm: Measure) {
  let narrow = mm.runAt(0.94);
  for (const f of [0.6, 0.7, 0.8, 0.9]) {
    const r = mm.runAt(f);
    if (r.r - r.l < narrow.r - narrow.l) narrow = r;
  }
  const yHem = mm.box.y1 - (mm.box.y1 - mm.box.y0) * 0.03;
  const cx = (narrow.l + narrow.r) / 2;
  const runs = mm.runsAt(yHem);
  const at = runs.find((r) => r.l <= cx && r.r >= cx);
  // a hem much wider than the body means a sleeve touches it there: use the body's own width
  return at && at.r - at.l <= (narrow.r - narrow.l) * 1.35 ? { l: Math.min(at.l, narrow.l), r: Math.max(at.r, narrow.r) } : narrow;
}

/**
 * The front's hem (AI's [x, y] fractions of the picture) on the canvas, if something really hangs
 * below it on the picture (the back, a peplum's back, a lining); null for an ordinary hem.
 * Stretched to the body's sides, so nothing of the back pokes out past the ends of the line.
 */
function frontHemLine(pts: [number, number][], mm: Measure, rect: Rect): [number, number][] | null {
  const s = rect.w / mm.w;
  const px = pts.map(([fx, fy]) => [fx * mm.w, fy * mm.h] as [number, number]).sort((a, b) => a[0] - b[0]);
  const body = bodyNearHem(mm);
  const h = mm.box.y1 - mm.box.y0;
  // how far the picture hangs below the line, across the middle of the body
  let gap = 0, n = 0;
  for (let i = 1; i < 6; i++) {
    const x = body.l + ((body.r - body.l) * i) / 6;
    const b = mm.bottomAt(x);
    const j = px.findIndex((p) => p[0] >= x);
    if (b === null || j <= 0) continue;
    const [x0, y0] = px[j - 1], [x1, y1] = px[j];
    const y = y0 + ((y1 - y0) * (x - x0)) / Math.max(1e-6, x1 - x0);
    gap += b - y; n++;
  }
  if (n < 3 || gap / n < h * 0.04) return null; // the front is (about) the bottom: an ordinary hem
  const pad = (body.r - body.l) * 0.06;
  const line = [...px];
  if (line[0][0] > body.l - pad) line.unshift([body.l - pad, line[0][1]]);
  if (line[line.length - 1][0] < body.r + pad) line.push([body.r + pad, line[line.length - 1][1]]);
  return line.map(([x, y]) => [rect.x + x * s, rect.y + y * s]);
}

/** Clip for trousers under an untucked top: only what's below the top's hem shows. */
function belowHem(mm: Measure, rect: Rect, long = true, leg?: { mm: Measure; rect: Rect }, front?: [number, number][]) {
  const s = rect.w / mm.w;
  const pts: [number, number][] = [];
  if (front) {
    // the front's hem, as found by AI (the back below it is drawn behind the legwear)
    for (const [x, y] of front) pts.push([x, y - 3]);
  } else {
    const body = bodyNearHem(mm);
    const n = 24;
    // sample just inside the body's edges (the run's right end is one past its last column)
    const inset = Math.max(1, (body.r - body.l) * 0.01);
    for (let i = 0; i <= n; i++) {
      const x = body.l + inset + ((body.r - body.l - 2 * inset) * i) / n;
      const b = mm.bottomAt(x);
      if (b !== null) pts.push([rect.x + x * s, rect.y + b * s - 3]); // a little under the hem, so no gap shows
    }
  }
  const f = (v: number) => v.toFixed(1);
  // The bottom of the top's own outline: beside the top, the trousers are always hidden down to
  // near it, however the hem was measured (a see-through lace hem, a side slit or a soft edge can
  // make single columns look short, which let the trousers' hips show beside it).
  const bottom = rect.y + mm.box.y1 * s, tall = (mm.box.y1 - mm.box.y0) * s;
  const floor = bottom - tall * 0.06;
  if (pts.length < 2) return `M-2000,-2000 H3000 V4000 H-2000 Z M-2000,-2000 H3000 V${f(long ? floor : bottom - 3)} H-2000 Z`;
  const [xl] = pts[0], [xr] = pts[pts.length - 1];
  let yl = pts[0][1], yr = pts[pts.length - 1][1];
  if (long) {
    const usual = pts.map((p) => p[1]).sort((p, q) => p - q)[Math.floor(pts.length / 2)];
    const side = Math.max(usual, floor);
    yl = Math.max(yl, side); yr = Math.max(yr, side);
    pts[0] = [xl, yl]; pts[pts.length - 1] = [xr, yr];
  }
  const hem = pts.slice().reverse().map(([x, y]) => `L${f(x)},${f(y)}`).join(" ");

  // A shirt or T-shirt over trousers a little wider than its hem: the trousers' sides start at
  // the hem's corners and widen to their full width a short way down, like hips under a shirt.
  // (Not a hard cut, which leaves white notches, and not square corners poking out.)
  if (!long && leg) {
    const ls = leg.rect.w / leg.mm.w;
    const edges = (y: number) => {
      const runs = leg.mm.runsAt((y - leg.rect.y) / ls);
      if (!runs.length) return null;
      return { l: leg.rect.x + Math.min(...runs.map((u) => u.l)) * ls, r: leg.rect.x + Math.max(...runs.map((u) => u.r)) * ls };
    };
    const legH = (leg.mm.box.y1 - leg.mm.box.y0) * ls;
    const legBottom = leg.rect.y + leg.mm.box.y1 * ls;
    // One side's curve, from the hem's corner (cx, cy) out to the legwear's edge. The wider the
    // legwear is than the hem there (a flared skirt much more than slim trousers), the longer and
    // gentler the curve; it ends running the same way as the legwear's own edge, so there's no kink.
    const side = (cx: number, cy: number, dirn: 1 | -1) => {
      const edgeAt = (y: number) => { const e = edges(Math.min(y, legBottom - 2)); return e ? (dirn > 0 ? e.r : e.l) : null; };
      const out = (y: number) => { const e = edgeAt(y); return e === null ? 0 : (e - cx) * dirn; }; // how far the edge is beyond the hem corner
      const first = out(cy + Math.max(6, legH * 0.08));
      if (first <= 0.5) return null; // not wider than the hem: nothing to hide
      const T = Math.min(legH * 0.35, Math.max(8, legH * 0.06, first * 3));
      const y3 = cy + T, x3 = edgeAt(y3);
      if (x3 === null || (x3 - cx) * dirn <= 0.5) return null;
      const below = edgeAt(y3 + Math.max(2, T * 0.1));
      const slope = below === null ? 0 : (below - x3) / Math.max(2, T * 0.1); // the edge's own direction (dx per dy)
      const c1 = { x: cx + (x3 - cx) * 0.55, y: cy + T * 0.12 };              // leaves the corner heading outward
      const c2 = { x: x3 - slope * T * 0.4, y: y3 - T * 0.4 };                // arrives along the edge
      return { x3, y3, c1, c2 };
    };
    const L = side(xl, yl, -1), R = side(xr, yr, 1);
    const leftOut = L ? `C${f(L.c1.x)},${f(L.c1.y)} ${f(L.c2.x)},${f(L.c2.y)} ${f(L.x3)},${f(L.y3)} ` : "";
    const rightIn = R ? `H${f(R.x3)} C${f(R.c2.x)},${f(R.c2.y)} ${f(R.c1.x)},${f(R.c1.y)} ${f(xr)},${f(yr)}` : `H${f(xr)}`;
    return [
      "M-2000,-2000 H3000 V4000 H-2000 Z",
      // hidden (even-odd): everything above the hem, and beside it down to the hip curve
      `M-2000,-2000 H3000 V${f(R ? R.y3 : yr)} ${rightIn} ${hem} L${f(xl)},${f(yl)} ${leftOut}H-2000 Z`,
    ].join(" ");
  }

  return [
    "M-2000,-2000 H3000 V4000 H-2000 Z",
    `M-2000,-2000 H3000 V${f(yr)} H${f(xr)} ${hem} L${f(xl)},${f(yl)} H-2000 Z`, // everything above the hem: hidden (even-odd)
  ].join(" ");
}

/**
 * The part of a top that stays visible when it's tucked in: everything except the body
 * of the shirt below the front edge of the waistband. The cut follows the body's own
 * outline row by row (so the shirt tails don't peek out beside the thighs) and leaves
 * the sleeves, which hang beside the body, alone. The waistband edge is a shallow curve,
 * lowest in the middle, like the front of a worn waistband.
 */
function tuckPath(mm: Measure, rect: Rect, band: { top: number; l: number; r: number }) {
  const s = rect.w / mm.w;
  const toImg = (y: number) => (y - rect.y) / s;
  const y = band.top + 2; // waistband edge at the sides
  const dip = (band.r - band.l) * 0.12; // how far the front edge sits below the back of the waistband, in the middle
  const cx = (CX - rect.x) / s; // mannequin centre, in image px

  // body outline, row by row, from the waistband down to the bottom of the top
  const yTop = toImg(y), yEnd = mm.box.y1 + 2;
  const rows: { y: number; l: number; r: number }[] = [];
  let prev: { l: number; r: number } | null = null;
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const yi = yTop + ((yEnd - yTop) * i) / steps;
    const runs = mm.runsAt(yi);
    if (!runs.length) { if (prev) rows.push({ y: yi, ...prev }); continue; }
    // the body is the run through the centre (or the one nearest to it)
    let body = runs.reduce((a, b) => (Math.abs((b.l + b.r) / 2 - cx) < Math.abs((a.l + a.r) / 2 - cx) ? b : a));
    // a sleeve touching the body makes the run jump wider: keep the body's previous edges there
    if (prev && runs.length < 3) {
      if (body.l < prev.l - (prev.r - prev.l) * 0.12) body = { ...body, l: prev.l };
      if (body.r > prev.r + (prev.r - prev.l) * 0.12) body = { ...body, r: prev.r };
    }
    // never narrower than the row above (a curved hem's faint edge pixels would show)
    if (prev) body = { l: Math.min(body.l, prev.l), r: Math.max(body.r, prev.r) };
    prev = body;
    rows.push({ y: yi, l: body.l, r: body.r });
  }
  if (!rows.length) return undefined;

  const f = (n: number) => n.toFixed(1);
  const X = (px: number) => rect.x + px * s;
  const Y = (py: number) => rect.y + py * s;
  const pad = 2;
  const L0 = Math.min(X(rows[0].l) - pad, band.l), R0 = Math.max(X(rows[0].r) + pad, band.r);
  const right = rows.map((r) => `L${f(X(r.r) + pad)},${f(Y(r.y))}`).join(" ");
  const left = rows.slice().reverse().map((r) => `L${f(X(r.l) - pad)},${f(Y(r.y))}`).join(" ");
  const last = rows[rows.length - 1];
  // outer frame + the hidden body as a hole (even-odd)
  return [
    "M-2000,-2000 H3000 V4000 H-2000 Z",
    `M${f(L0)},${f(y)} L${f(band.l)},${f(y)} Q${f(CX)},${f(y + dip * 2)} ${f(band.r)},${f(y)} L${f(R0)},${f(y)}`
      + ` ${right} L${f(X(last.r) + pad)},${f(Y(last.y) + 20)} L${f(X(last.l) - pad)},${f(Y(last.y) + 20)} ${left} Z`,
  ].join(" ");
}