// The dressing rules: which body spot each item goes to, in what order things are
// layered, and how each picture is scaled and positioned on the mannequin.

import type { Item } from "@/lib/types";
import type { OutfitAvatarOptions } from "./config";
import { KX, KY, type Body, type Pt } from "./geometry";
import type { Measure } from "./measure";

export type Slot =
  | "top" | "inner" | "outer" | "bottoms" | "tights" | "dress" | "robe"
  | "shoes" | "socks" | "hat" | "hijab" | "glasses" | "earrings" | "necklace" | "scarf" | "tie" | "belt"
  | "watch" | "bracelet" | "ring" | "gloves" | "handbag" | "shoulderbag" | "backpack" | "bubble";

export type Rect = { x: number; y: number; w: number; h: number };

export type Draw = {
  item: Item;
  slot: Slot;
  z: number;
  rect: Rect; // where the whole picture is drawn (SVG units)
  clipRect?: Rect; // only show this part (e.g. tucked-in top, one earring of a pair)
  clipCircle?: { cx: number; cy: number; r: number }; // e.g. just the watch face at the wrist
  rotate?: { deg: number; cx: number; cy: number };
  fabric?: "hijab" | "scarf"; // drawn as a shape filled with the item's fabric
};

export type Bubble = { item: Item; anchor: Pt | null };

export type Dressed = { draws: Draw[]; bubbles: Bubble[]; notes: string[]; hideHair: boolean; hasTopAndBottom: boolean };

const has = (re: RegExp, item: Item) => re.test([item.name, ...(item.tags ?? []), item.ai_description ?? ""].join(" ").toLowerCase());

const INNER = /\b(t-?shirt|tee|tank|vest|camisole|cami|undershirt|singlet)\b/;

/** Which body spot an item goes to. */
export function slotOf(item: Item): Slot {
  const t = (re: RegExp) => has(re, item);
  const name = (re: RegExp) => re.test(item.name.toLowerCase());
  switch (item.category) {
    case "top": return "top";
    case "outerwear": return "outer";
    case "bottom": return name(/tights|stockings|leggings/) ? "tights" : "bottoms";
    case "dress": return t(/\b(abaya|kandura|dishdasha|jalabiya|jilbab|kaftan|thobe|thawb)\b/) ? "robe" : "dress";
    case "shoes": return name(/\bsocks?\b/) ? "socks" : "shoes";
    case "jewelry":
      if (name(/watch/)) return "watch";
      if (name(/earring|\bstuds?\b|hoops?\b/)) return "earrings";
      if (name(/\brings?\b|band\b/)) return "ring";
      if (name(/bracelet|bangle|cuff\b|anklet/)) return "bracelet";
      if (name(/necklace|chain|pendant|choker|locket/)) return "necklace";
      return "bubble";
    case "bag":
      if (name(/backpack|rucksack/)) return "backpack";
      if (name(/cross-?body|sling|messenger|shoulder|tote|satchel|hobo/)) return "shoulderbag";
      if (name(/wallet|card ?holder|coin purse|key ?pouch/)) return "bubble";
      return "handbag";
    case "accessory":
      if (name(/hijab|head ?scarf|shayla|khimar|niqab|turban|al-?amira|underscarf/)) return "hijab";
      if (name(/\bcap\b|hat\b|beanie|beret|fedora|bucket|visor|ghutra|shemagh|kufi|taqiyah/)) return "hat";
      if (name(/sunglass|glasses|eyewear|spectacles/)) return "glasses";
      if (name(/\bbelt\b/)) return "belt";
      if (name(/\btie\b|bow ?tie|necktie/)) return "tie";
      if (name(/glove|mitten/)) return "gloves";
      if (name(/scarf|shawl|pashmina|stole|dupatta|snood/)) return "scarf";
      if (name(/\bsocks?\b/)) return "socks";
      if (name(/tights|stockings/)) return "tights";
      if (name(/watch/)) return "watch";
      return "bubble";
    default: return "bubble";
  }
}

const SMALL: Slot[] = ["watch", "bracelet", "ring", "earrings", "necklace"];

/**
 * Picture placement: scale so `measured` px becomes `target` SVG units (horizontally), and pin
 * imgPt onto svgPt. `sy` = vertical scale relative to horizontal (garments use the body's own
 * KY/KX ratio, so their length matches the body).
 */
function place(m: Measure, target: number, measured: number, imgPt: Pt, svgPt: Pt, sy = 1, sxFactor = 1): Rect {
  const s = target / Math.max(1, measured);
  const sx = s * sxFactor, syy = s * sy;
  return { x: svgPt.x - imgPt.x * sx, y: svgPt.y - imgPt.y * syy, w: m.w * sx, h: m.h * syy };
}

const E = KY / KX; // garments: same vertical/horizontal ratio as the body

/** Widest solid run across a garment's shoulder area (shoulder seam to shoulder seam incl. sleeve caps). */
function shoulderRun(mm: Measure) {
  let best = mm.runAt(0.06);
  for (const f of [0.04, 0.08, 0.1, 0.12, 0.14]) {
    const r = mm.runAt(f);
    if (r.r - r.l > best.r - best.l) best = r;
  }
  return best;
}

export function dressUp(items: Item[], measures: Map<string, Measure>, bd: Body, opts: OutfitAvatarOptions): Dressed {
  const notes: string[] = [];
  const draws: Draw[] = [];
  const bubbles: Bubble[] = [];

  // ── pick what's worn: later additions win for single slots; small pieces stack ──
  const by = new Map<Slot, Item[]>();
  for (const it of items) by.set(slotOf(it), [...(by.get(slotOf(it)) ?? []), it]);
  const last = (s: Slot) => by.get(s)?.at(-1);
  const all = (s: Slot, max: number) => (by.get(s) ?? []).slice(-max);

  // Tops: at most two (one inner, one outer layer).
  const tops = all("top", 3);
  let innerTop: Item | undefined, mainTop: Item | undefined;
  if (tops.length >= 2) {
    const inner = tops.find((t) => has(INNER, t)) ?? tops[0];
    innerTop = inner;
    mainTop = [...tops].reverse().find((t) => t !== inner);
    if (tops.length > 2) notes.push("Only two tops are shown at once.");
  } else mainTop = tops[0];

  const hijab = last("hijab");
  const shoes = last("shoes");
  const tucked = Boolean(opts.tucked);
  const bottoms = last("bottoms");
  const anyTop = Boolean(mainTop || innerTop);
  const { cx, head, neck, shoulderY, half, y, hand, foot, ears, arm } = bd;
  const m = (it?: Item) => (it ? measures.get(it.id) : undefined);

  // Tucked tops are cut off just below the waistband and sit under the trousers/skirt.
  const tuckClip: Rect = { x: -400, y: -400, w: 1200, h: 400 + y.waist + 22 };

  const addTop = (it: Item | undefined, slot: "top" | "inner") => {
    const mm = m(it); if (!it || !mm) return;
    // Shoulders of the garment sit on the shoulders of the body, so sleeves follow the arms.
    const run = shoulderRun(mm);
    const rect = place(mm, 2 * half.shoulder * (slot === "inner" ? 0.95 : 1.04), run.r - run.l,
      { x: (run.l + run.r) / 2, y: mm.box.y0 }, { x: cx, y: neck.bottom - (slot === "inner" ? 8 : 12) }, E);
    const isTucked = tucked && bottoms;
    // An under-layer only shows its body (collar and hem), never its sleeves.
    const innerClip: Rect = { x: cx - half.shoulder * 0.82, y: -400, w: half.shoulder * 1.64, h: 2000 };
    let clipRect = isTucked ? tuckClip : undefined;
    if (slot === "inner" && innerTop && mainTop) {
      clipRect = clipRect
        ? { x: innerClip.x, y: clipRect.y, w: innerClip.w, h: clipRect.h }
        : innerClip;
    }
    draws.push({ item: it, slot, z: isTucked ? (slot === "inner" ? 21 : 22) : (slot === "inner" ? 28 : 30), rect, clipRect });
  };
  addTop(innerTop, "inner");
  addTop(mainTop, "top");

  const outer = last("outer"), om = m(outer);
  if (outer && om) {
    const run = shoulderRun(om);
    draws.push({ item: outer, slot: "outer", z: 45, rect: place(om, 2 * half.shoulder * 1.1, run.r - run.l, { x: (run.l + run.r) / 2, y: om.box.y0 }, { x: cx, y: neck.bottom - 16 }, E) });
  }

  for (const s of ["tights", "bottoms"] as const) {
    const it = s === "tights" ? last("tights") : bottoms, mm = m(it);
    if (!it || !mm) continue;
    // A flat waistband is half the waist's circumference (≈1.33× the front width). Use that for
    // the true size, then draw a little narrower because on a body it wraps round to the back.
    const run = mm.runAt(0.02);
    const narrow = s === "tights" ? 0.78 : 0.86;
    // Hems stop at the sole (long trousers don't hang below the shoes).
    draws.push({ item: it, slot: s, z: s === "tights" ? 18 : 25, rect: place(mm, 2 * half.waist * 1.33, run.r - run.l, { x: (run.l + run.r) / 2, y: mm.box.y0 }, { x: cx, y: y.waist - 6 }, E, narrow),
      clipRect: { x: -400, y: -400, w: 1200, h: 400 + y.sole - 6 } });
  }

  for (const s of ["dress", "robe"] as const) {
    const it = last(s), mm = m(it);
    if (!it || !mm) continue;
    const run = shoulderRun(mm);
    draws.push({ item: it, slot: s, z: 35, rect: place(mm, 2 * half.shoulder * 1.02, run.r - run.l, { x: (run.l + run.r) / 2, y: mm.box.y0 }, { x: cx, y: neck.bottom - 12 }, E) });
  }

  const feetSpan = (foot.R.x - foot.L.x + 2 * foot.rx) * 1.12;
  if (shoes && m(shoes)) {
    const mm = m(shoes)!;
    draws.push({ item: shoes, slot: "shoes", z: 50, rect: place(mm, feetSpan, mm.box.x1 - mm.box.x0, { x: (mm.box.x0 + mm.box.x1) / 2, y: mm.box.y1 }, { x: cx, y: y.sole + 4 }) });
  }
  const socks = last("socks");
  if (socks && !shoes && m(socks)) {
    const mm = m(socks)!;
    draws.push({ item: socks, slot: "socks", z: 15, rect: place(mm, feetSpan * 0.9, mm.box.x1 - mm.box.x0, { x: (mm.box.x0 + mm.box.x1) / 2, y: mm.box.y1 }, { x: cx, y: y.sole + 2 }) });
  } else if (socks && shoes) notes.push("Socks are hidden inside the shoes.");

  // Head
  if (hijab && m(hijab)) draws.push({ item: hijab, slot: "hijab", z: 58, rect: { x: 0, y: 0, w: 0, h: 0 }, fabric: "hijab" });
  const hat = last("hat"), hm = m(hat);
  if (hat && hm) {
    draws.push({ item: hat, slot: "hat", z: 62, rect: place(hm, 2 * head.rx * (hijab ? 1.55 : 1.4), hm.box.x1 - hm.box.x0, { x: (hm.box.x0 + hm.box.x1) / 2, y: hm.box.y1 }, { x: cx, y: head.cy - head.ry * 0.3 }) });
  }
  const glasses = last("glasses"), gm = m(glasses);
  if (glasses && gm) {
    draws.push({ item: glasses, slot: "glasses", z: 64, rect: place(gm, 2 * head.rx * 1.18, gm.box.x1 - gm.box.x0, { x: (gm.box.x0 + gm.box.x1) / 2, y: (gm.box.y0 + gm.box.y1) / 2 }, { x: cx, y: head.cy - 4 }) });
  }

  // Earrings: a picture of a pair is split, one half on each ear. Hidden under a hijab.
  const earrings = last("earrings"), em = m(earrings);
  if (earrings && em) {
    if (hijab) notes.push("Earrings are hidden under the hijab.");
    else {
      const bw = em.box.x1 - em.box.x0, bh = em.box.y1 - em.box.y0;
      const pair = bw > bh * 0.8;
      for (const side of ["L", "R"] as const) {
        const ear = ears[side];
        const fx = pair ? (side === "L" ? 0.25 : 0.75) : 0.5;
        const rect = place(em, 30, bh, { x: em.box.x0 + bw * fx, y: em.box.y0 }, { x: ear.x, y: ear.y + 6 });
        const s = rect.w / em.w;
        const clipRect = pair
          ? { x: rect.x + (em.box.x0 + (side === "L" ? 0 : bw / 2)) * s, y: rect.y, w: (bw / 2) * s, h: rect.h }
          : undefined;
        draws.push({ item: earrings, slot: "earrings", z: 66, rect, clipRect });
      }
    }
  }

  // Neck (necklaces sit under a hijab: shown only as close-ups)
  if (hijab && by.get("necklace")?.length) notes.push("Necklaces are under the hijab.");
  all("necklace", 3).forEach((it, k) => {
    const mm = m(it); if (!mm) return;
    if (hijab) { bubbles.push({ item: it, anchor: null }); return; }
    draws.push({ item: it, slot: "necklace", z: 55 + k * 0.1, rect: place(mm, 2 * neck.half * (3.1 + 0.5 * k), mm.box.x1 - mm.box.x0, { x: (mm.box.x0 + mm.box.x1) / 2, y: mm.box.y0 }, { x: cx, y: neck.bottom - 12 + 16 * k }) });
  });
  const scarf = last("scarf");
  if (scarf && m(scarf)) draws.push({ item: scarf, slot: "scarf", z: 52, rect: { x: 0, y: 0, w: 0, h: 0 }, fabric: "scarf" });
  const tie = last("tie"), tm = m(tie);
  if (tie && tm) {
    draws.push({ item: tie, slot: "tie", z: 38, rect: place(tm, neck.half * 2.1, tm.box.x1 - tm.box.x0, { x: (tm.box.x0 + tm.box.x1) / 2, y: tm.box.y0 }, { x: cx, y: neck.bottom - 6 }) });
  }
  const belt = last("belt"), bm = m(belt);
  if (belt && bm) {
    const visible = !anyTop || tucked;
    draws.push({ item: belt, slot: "belt", z: visible ? 27 : 24, rect: place(bm, 2 * half.waist * 1.16, bm.box.x1 - bm.box.x0, { x: (bm.box.x0 + bm.box.x1) / 2, y: (bm.box.y0 + bm.box.y1) / 2 }, { x: cx, y: y.waist + 10 }) });
    if (!visible && bottoms) notes.push("Tuck the top in to show the belt.");
  }

  // Wrists and hands. Watch on the person's left wrist (viewer's right); bracelets stack.
  const wristR = arm.R[2], wristL = arm.L[2];
  const along = (w: Pt, side: -1 | 1, k: number): Pt => {
    const a = (arm.angle * Math.PI) / 180;
    return { x: w.x - side * Math.sin(a) * k, y: w.y - Math.cos(a) * k };
  };
  const wristPiece = (it: Item, slot: "watch" | "bracelet", w: Pt, side: -1 | 1, k: number) => {
    const mm = m(it); if (!mm) return;
    const c = along(w, side, 6 + k * 11);
    const target = arm.fore * (slot === "watch" ? 1.15 : 1.25);
    const rect = place(mm, target, mm.box.x1 - mm.box.x0, { x: (mm.box.x0 + mm.box.x1) / 2, y: (mm.box.y0 + mm.box.y1) / 2 }, c);
    draws.push({ item: it, slot, z: 70 + k * 0.1, rect, rotate: { deg: -side * arm.angle, cx: c.x, cy: c.y }, clipCircle: { cx: c.x, cy: c.y, r: target * 0.75 } });
  };
  const watch = last("watch");
  if (watch) wristPiece(watch, "watch", wristR, 1, 0);
  all("bracelet", 4).forEach((it, k) => {
    // first bracelets go on the free wrist, then stack
    const onLeft = k % 2 === 0;
    wristPiece(it, "bracelet", onLeft ? wristL : wristR, onLeft ? -1 : 1, onLeft ? Math.floor(k / 2) : Math.floor(k / 2) + (watch ? 1 : 0));
  });
  all("ring", 5).forEach((it, k) => {
    const mm = m(it); if (!mm) return;
    const h = k % 2 === 0 ? hand.L : hand.R;
    const c = { x: h.x + (k % 2 === 0 ? 2 : -2), y: h.y + 8 + Math.floor(k / 2) * 7 };
    draws.push({ item: it, slot: "ring", z: 71, rect: place(mm, 13, mm.box.x1 - mm.box.x0, { x: (mm.box.x0 + mm.box.x1) / 2, y: (mm.box.y0 + mm.box.y1) / 2 }, c) });
  });
  const gloves = last("gloves"), glm = m(gloves);
  if (gloves && glm) {
    const bw = glm.box.x1 - glm.box.x0;
    for (const side of ["L", "R"] as const) {
      const h = hand[side];
      const rect = place(glm, hand.rx * 3.2, bw / 2, { x: glm.box.x0 + bw * (side === "L" ? 0.25 : 0.75), y: (glm.box.y0 + glm.box.y1) / 2 }, h);
      const s = rect.w / glm.w;
      draws.push({ item: gloves, slot: "gloves", z: 69, rect, clipRect: { x: rect.x + (glm.box.x0 + (side === "L" ? 0 : bw / 2)) * s, y: rect.y, w: (bw / 2) * s, h: rect.h } });
    }
  }

  // Bags
  const hb = last("handbag"), hbm = m(hb);
  if (hb && hbm) draws.push({ item: hb, slot: "handbag", z: 72, rect: place(hbm, 2 * half.hip * 0.85, hbm.box.x1 - hbm.box.x0, { x: (hbm.box.x0 + hbm.box.x1) / 2, y: hbm.box.y0 }, { x: hand.L.x - 6, y: hand.L.y - 10 }) });
  const sb = last("shoulderbag"), sbm = m(sb);
  if (sb && sbm) draws.push({ item: sb, slot: "shoulderbag", z: 74, rect: place(sbm, 2 * half.hip * 1.0, sbm.box.x1 - sbm.box.x0, { x: (sbm.box.x0 + sbm.box.x1) / 2, y: sbm.box.y0 }, { x: cx + half.shoulder * 0.55, y: shoulderY - 6 }) });
  const bp = last("backpack"), bpm = m(bp);
  if (bp && bpm) draws.push({ item: bp, slot: "backpack", z: 5, rect: place(bpm, 2 * half.shoulder * 1.08, bpm.box.x1 - bpm.box.x0, { x: (bpm.box.x0 + bpm.box.x1) / 2, y: bpm.box.y0 }, { x: cx, y: shoulderY - 30 }) });

  // Close-up bubbles for small pieces and anything without a body spot.
  const anchorFor = (d: Draw): Pt =>
    d.clipCircle ? { x: d.clipCircle.cx, y: d.clipCircle.cy }
      : { x: d.rect.x + d.rect.w / 2, y: d.rect.y + d.rect.h / 2 };
  const seen = new Set<string>();
  for (const d of draws) {
    if (!SMALL.includes(d.slot) || seen.has(d.item.id)) continue;
    seen.add(d.item.id);
    const a = d.slot === "earrings" ? { x: ears.L.x, y: ears.L.y + 10 } : anchorFor(d);
    bubbles.push({ item: d.item, anchor: a });
  }
  if (earrings && hijab) bubbles.push({ item: earrings, anchor: null });
  for (const it of by.get("bubble") ?? []) bubbles.push({ item: it, anchor: null });

  return { draws, bubbles, notes, hideHair: Boolean(hijab), hasTopAndBottom: anyTop && Boolean(bottoms) };
}
