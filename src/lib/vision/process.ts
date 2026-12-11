"use client";

import { DETECTION_LABELS, FASHION_LABELS, SEGMENT_LABELS, type CategoryId } from "../constants";
import { vision } from "./client";
import { decontaminate, keyMatte } from "./matte";
import { aiAnalyze, aiRedraw, AiError, type AiItem } from "../ai";
import {
  autoLevels, blurMask, boxArea, components, dominantColor, filterDetections, keepComponents,
  resizeMask, straightenAngle, type Box,
} from "./geometry";

export type Mode = "laid" | "worn" | "shop";

export type Candidate = {
  key: string;
  name: string;
  category: CategoryId;
  color: string;
  colorHex: string;
  seasons: string[];
  cutout: Blob;
  url: string;
  include: boolean;
  photoIndex: number;
  /** AI items: redraw again (costs another redraw), with the card's current name and category. */
  redo?: (edits?: Edits) => Promise<{ cutout: Blob; url: string }>;
  /** Found, but no studio photo made yet: the picture is a crop of the photo. */
  draft?: boolean;
  /** For a draft: make its studio photo (one redraw), as the card now says it is. */
  make?: (edits: Edits) => Promise<Candidate>;
  /** Shown on the review card, e.g. why the AI redraw wasn't used. */
  note?: string;
  /** Studio photo still being made. */
  pending?: boolean;
  /** Optional photo of the back. */
  back?: BackSide;
  backdrop?: string;
  facing?: string;
  fit?: string;
  brand?: string;
  brandEvidence?: string;
  size?: string;
  material?: string;
  pattern?: string;
  formality?: string;
  care?: string;
  tags?: string[];
  aiDescription?: string;
};

/** What the person set on the review card before the studio photo is made. */
export type Edits = { name: string; category: CategoryId };

type Canvas = HTMLCanvasElement;
const MAX_SIDE = 1600;
const OUT_SIDE = 900;

// ───────────────────────── canvas helpers ─────────────────────────

function makeCanvas(w: number, h: number): [Canvas, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  return [c, ctx];
}

export function toBlob(c: Canvas, type: string, quality?: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not encode image"))), type, quality));
}

/** WebP keeps transparency and is small; Safari falls back to PNG. */
export async function encodeCutout(c: Canvas): Promise<Blob> {
  const webp = await toBlob(c, "image/webp", 0.9);
  return webp.type === "image/webp" ? webp : toBlob(c, "image/png");
}

export async function loadPhoto(file: Blob, maxSide = MAX_SIDE): Promise<Canvas> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  } catch {
    bmp = await createImageBitmap(file);
  }
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const [c, ctx] = makeCanvas(bmp.width * s, bmp.height * s);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

function crop(src: Canvas, b: Box): Canvas {
  const [c, ctx] = makeCanvas(b.xmax - b.xmin, b.ymax - b.ymin);
  ctx.drawImage(src, b.xmin, b.ymin, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

function alphaBox(a: Uint8Array, w: number, h: number, t = 16): Box | null {
  let xmin = w, ymin = h, xmax = -1, ymax = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (a[y * w + x] > t) {
        if (x < xmin) xmin = x; if (x > xmax) xmax = x;
        if (y < ymin) ymin = y; if (y > ymax) ymax = y;
      }
  return xmax < 0 ? null : { xmin, ymin, xmax: xmax + 1, ymax: ymax + 1 };
}

function extractAlpha(img: ImageData) {
  const a = new Uint8Array(img.width * img.height);
  for (let i = 0; i < a.length; i++) a[i] = img.data[i * 4 + 3];
  return a;
}

/** Cut a region out of `src` using a same-size alpha mask → RGBA canvas cropped to the mask. */
function cutWithMask(src: Canvas, region: Box, alpha: Uint8Array): Canvas | null {
  const w = region.xmax - region.xmin, h = region.ymax - region.ymin;
  const bb = alphaBox(alpha, w, h);
  if (!bb) return null;
  const c = crop(src, { xmin: region.xmin + bb.xmin, ymin: region.ymin + bb.ymin, xmax: region.xmin + bb.xmax, ymax: region.ymin + bb.ymax });
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      img.data[(y * c.width + x) * 4 + 3] = alpha[(y + bb.ymin) * w + (x + bb.xmin)];
  ctx.putImageData(img, 0, 0);
  return c;
}

// ───────────────────────── tidy-up ─────────────────────────

/**
 * Straighten (rotate so the garment sits square), gently correct contrast,
 * and centre it on a transparent square-ish canvas.
 */
export function finishItem(cut: Canvas, { straighten = true, enhance = true } = {}) {
  let c = cut;
  if (straighten) {
    const a = extractAlpha(c.getContext("2d")!.getImageData(0, 0, c.width, c.height));
    const deg = straightenAngle(a, c.width, c.height);
    if (deg) {
      const t = (deg * Math.PI) / 180;
      const W = Math.abs(c.width * Math.cos(t)) + Math.abs(c.height * Math.sin(t));
      const H = Math.abs(c.width * Math.sin(t)) + Math.abs(c.height * Math.cos(t));
      const [r, rctx] = makeCanvas(W, H);
      rctx.imageSmoothingQuality = "high";
      rctx.translate(r.width / 2, r.height / 2);
      rctx.rotate(t);
      rctx.drawImage(c, -c.width / 2, -c.height / 2);
      const ra = extractAlpha(rctx.getImageData(0, 0, r.width, r.height));
      const bb = alphaBox(ra, r.width, r.height);
      c = bb ? crop(r, bb) : r;
    }
  }

  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const color = dominantColor(img.data); // from the untouched pixels
  if (enhance) {
    autoLevels(img.data);
    ctx.putImageData(img, 0, 0);
  }

  const pad = 0.06;
  const scale = Math.min(OUT_SIDE / (c.width * (1 + 2 * pad)), OUT_SIDE / (c.height * (1 + 2 * pad)), 1.5);
  const dw = c.width * scale, dh = c.height * scale;
  const side = Math.max(dw, dh) * (1 + 2 * pad);
  const [out, octx] = makeCanvas(side, side);
  octx.imageSmoothingQuality = "high";
  octx.drawImage(c, (side - dw) / 2, (side - dh) / 2, dw, dh);
  return { canvas: out, color };
}

const SEASON_HINTS: Record<string, string[]> = {
  shorts: ["summer"], "tank top": ["summer"], sandals: ["summer"],
  coat: ["autumn", "winter"], boots: ["autumn", "winter"], sweater: ["autumn", "winter"],
  hoodie: ["autumn", "winter"], scarf: ["autumn", "winter"],
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

async function toCandidate(cut: Canvas, label: string, category: CategoryId, photoIndex: number, opts?: { straighten?: boolean }): Promise<Candidate> {
  const { canvas, color } = finishItem(cut, { straighten: opts?.straighten ?? true });
  const blob = await encodeCutout(canvas);
  return {
    key: crypto.randomUUID(),
    name: label ? cap(`${color.name} ${label}`) : cap(`${color.name} item`),
    category,
    color: color.name,
    colorHex: color.hex,
    seasons: SEASON_HINTS[label] ?? [],
    cutout: blob,
    url: URL.createObjectURL(blob),
    include: true,
    photoIndex,
  };
}

// ───────────────────────── pipelines ─────────────────────────

// ── Detector settings (remembered per device) ──
// "full" = full-size detector (~600 MB once, most accurate), "light" = compressed (~150 MB).
const PREF_KEY = "hangtag.detector.pref";
const BROKEN_KEY = (d: string) => `hangtag.detector2.broken.${d}`;
const LOADING_KEY = "hangtag.detector2.loading";

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k: string) => { try { localStorage.removeItem(k); } catch {} },
};

export type DetectorPref = "full" | "light";
export const getDetectorPref = (): DetectorPref => (ls.get(PREF_KEY) === "light" ? "light" : "full");
export const setDetectorPref = (p: DetectorPref) => ls.set(PREF_KEY, p);
/** Detector weights: full precision (~120 MB) or compressed (~30 MB). */
const variantsFor = (p: DetectorPref) => (p === "full" ? ["fp32"] : ["q8"]);
const usableVariant = (p: DetectorPref) => variantsFor(p).find((v) => !ls.get(BROKEN_KEY(v)));

/** Called on page load: if the page died while loading the detector last time, don't try that variant again. */
export function recoverFromCrash() {
  const d = ls.get(LOADING_KEY);
  if (d) { ls.set(BROKEN_KEY(d), "1"); ls.del(LOADING_KEY); }
}

/** Which detector this device will use: "full", "light", or null (shape splitting only). */
export function detectorMode(): DetectorPref | null {
  const pref = getDetectorPref();
  if (usableVariant(pref)) return pref;
  if (pref === "full" && usableVariant("light")) return "light";
  return null;
}

export function resetDetector() {
  for (const v of ["fp32", "q8"]) ls.del(BROKEN_KEY(v));
  ls.del(LOADING_KEY);
}

/** Name a cut-out garment (zero-shot CLIP). Returns "" if unsure or unavailable. */
async function nameCut(cut: Canvas): Promise<string> {
  try {
    const side = 336;
    const [c, ctx] = makeCanvas(side, side);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, side, side);
    const s = Math.min((side * 0.9) / cut.width, (side * 0.9) / cut.height);
    ctx.drawImage(cut, (side - cut.width * s) / 2, (side - cut.height * s) / 2, cut.width * s, cut.height * s);
    const res = await vision.classify(await toBlob(c, "image/jpeg", 0.9), Object.keys(DETECTION_LABELS));
    return res[0] && res[0].score >= 0.12 ? res[0].label : "";
  } catch (err) {
    console.warn("Naming failed", err);
    return "";
  }
}

type Step = (msg: string) => void;

async function removeBgFull(src: Canvas): Promise<Uint8Array> {
  const blob = await toBlob(src, "image/jpeg", 0.92);
  const r = await vision.removeBg(blob);
  return resizeMask(r.alpha, r.width, r.height, src.width, src.height);
}

/** Shoes, socks and gloves are detected one by one: join a pair that sits side by side into one item. */
function mergePairs<T extends { label: string; score: number; box: Box }>(dets: T[]): T[] {
  const PAIRED = new Set(["shoes", "socks", "gloves"]);
  const out: T[] = [];
  const used = new Set<number>();
  dets.forEach((a, i) => {
    if (used.has(i)) return;
    if (PAIRED.has(a.label)) {
      const aw = a.box.xmax - a.box.xmin, ah = a.box.ymax - a.box.ymin;
      const j = dets.findIndex((b, k) => {
        if (k <= i || used.has(k) || b.label !== a.label) return false;
        const gapX = Math.max(0, Math.max(a.box.xmin, b.box.xmin) - Math.min(a.box.xmax, b.box.xmax));
        const gapY = Math.max(0, Math.max(a.box.ymin, b.box.ymin) - Math.min(a.box.ymax, b.box.ymax));
        return gapX < Math.max(aw, ah) && gapY < Math.max(aw, ah) * 0.5;
      });
      if (j >= 0) {
        used.add(j);
        const b = dets[j];
        out.push({ ...a, score: Math.max(a.score, b.score), box: {
          xmin: Math.min(a.box.xmin, b.box.xmin), ymin: Math.min(a.box.ymin, b.box.ymin),
          xmax: Math.max(a.box.xmax, b.box.xmax), ymax: Math.max(a.box.ymax, b.box.ymax),
        } });
        return;
      }
    }
    out.push(a);
  });
  return out;
}

/** One or more items laid out flat / on a hanger / on a bed. */
async function laidOut(src: Canvas, photoIndex: number, step: Step): Promise<Candidate[]> {
  const W = src.width, H = src.height;
  let dets: { label: string; score: number; box: Box }[] = [];
  const mode = detectorMode();
  if (mode) {
    const variant = usableVariant(mode)!;
    step("Looking for clothes in the photo…");
    ls.set(LOADING_KEY, variant); // if the page crashes (out of memory) we'll know next time
    try {
      const raw = await vision.detect(await toBlob(src, "image/jpeg", 0.92), 0.45, variant);
      const garments = raw
        .filter((d) => FASHION_LABELS[d.label])
        .map((d) => ({ ...d, label: FASHION_LABELS[d.label].name }));
      dets = filterDetections(mergePairs(garments), W, H);
    } catch (err) {
      // This device can't run this detector variant: remember that and use shapes + naming instead.
      console.warn(`Detector (${variant}) unavailable, using shape splitting`, err);
      ls.set(BROKEN_KEY(variant), "1");
    } finally {
      ls.del(LOADING_KEY);
    }
  }


  // The detector's boxes only tell us WHERE each item is. The outline comes from
  // background removal on the whole photo, so parts outside a box (sleeves, straps)
  // are never cut off.
  step("Removing the background…");
  const alpha = await removeBgFull(src);
  const { labels, comps } = components(alpha, W, H);
  const minArea = W * H * 0.004;
  const big = comps.filter((c) => c.area >= minArea);
  const byId = new Map(big.map((c) => [c.id, c]));

  // How much of each shape falls inside each detection box.
  const overlap = dets.map((d) => {
    const m = new Map<number, number>();
    for (let y = Math.max(0, Math.floor(d.box.ymin)); y < Math.min(H, Math.ceil(d.box.ymax)); y++)
      for (let x = Math.max(0, Math.floor(d.box.xmin)); x < Math.min(W, Math.ceil(d.box.xmax)); x++) {
        const l = labels[y * W + x];
        if (l && byId.has(l)) m.set(l, (m.get(l) ?? 0) + 1);
      }
    return m;
  });

  // A detection claims a shape if a good part of the shape lies in its box, or it's the box's main shape.
  const claims = new Map<number, number[]>(); // shape id → detection indexes
  dets.forEach((_, k) => {
    let main = 0, mainN = 0;
    overlap[k].forEach((n, id) => {
      if (n > mainN) { mainN = n; main = id; }
      if (n >= byId.get(id)!.area * 0.25) claims.set(id, [...(claims.get(id) ?? []), k]);
    });
    if (main && !(claims.get(main) ?? []).includes(k)) claims.set(main, [...(claims.get(main) ?? []), k]);
  });

  // Assign every pixel of a claimed shape to one detection. A shape shared by
  // several detections (touching items) is split by box, then by nearest box.
  const owner = new Int8Array(W * H).fill(-1);
  const dist = (b: Box, x: number, y: number) =>
    Math.hypot(Math.max(b.xmin - x, 0, x - b.xmax), Math.max(b.ymin - y, 0, y - b.ymax));
  for (const [id, ks] of claims) {
    const c = byId.get(id)!;
    for (let y = c.box.ymin; y < c.box.ymax; y++)
      for (let x = c.box.xmin; x < c.box.xmax; x++) {
        const i = y * W + x;
        if (labels[i] !== id) continue;
        if (ks.length === 1) { owner[i] = ks[0]; continue; }
        let best = ks[0], bestD = Infinity, bestA = Infinity;
        for (const k of ks) {
          const b = dets[k].box, d = dist(b, x, y), a = boxArea(b);
          if (d < bestD || (d === bestD && a < bestA)) { best = k; bestD = d; bestA = a; }
        }
        owner[i] = best;
      }
  }

  const items: { mask: Uint8Array; label: string; category: CategoryId }[] = [];
  dets.forEach((d, k) => {
    const bin = new Uint8Array(W * H);
    let n = 0;
    for (let i = 0; i < bin.length; i++) if (owner[i] === k) { bin[i] = 255; n++; }
    if (n < minArea) return;
    const category = Object.values(FASHION_LABELS).find((f) => f.name === d.label)?.category ?? "other";
    items.push({ mask: bin, label: d.label, category });
  });
  // Big shapes no detection claimed (a missed item): add them too and name them.
  for (const c of big) {
    if (claims.has(c.id) || c.area < W * H * 0.02) continue;
    const bin = new Uint8Array(W * H);
    for (let i = 0; i < bin.length; i++) if (labels[i] === c.id) bin[i] = 255;
    items.push({ mask: bin, label: "", category: "other" });
  }

  if (!items.length) return [await toCandidate(src, "", "other", photoIndex, { straighten: false })];

  // Which item owns each pixel (0 = none), so one item's edge can't pick up a neighbour.
  const itemOf = new Uint8Array(W * H);
  items.forEach((it, n) => { for (let i = 0; i < it.mask.length; i++) if (it.mask[i]) itemOf[i] = n + 1; });

  const out: Candidate[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    step(items.length > 1 ? `Cleaning up item ${i + 1} of ${items.length}…` : "Cleaning up the edges…");
    const cut = await refineCut(src, alpha, it.mask, itemOf, i + 1);
    if (!cut) continue;
    let { label, category } = it;
    if (!label) {
      label = await nameCut(cut);
      category = DETECTION_LABELS[label] ?? "other";
    }
    out.push(await toCandidate(cut, label, category, photoIndex));
  }
  return out;
}

/**
 * Sharpen one item's outline: run background removal again on a close crop around
 * the WHOLE item (higher detail than the full photo), and keep only pixels near the
 * item's own shape so neighbouring pieces don't leak in.
 */
async function refineCut(src: Canvas, fullAlpha: Uint8Array, owned: Uint8Array, itemOf: Uint8Array, me: number): Promise<Canvas | null> {
  const W = src.width, H = src.height;
  const bb = alphaBox(owned, W, H, 0);
  if (!bb) return null;
  const pad = Math.round(Math.max(bb.xmax - bb.xmin, bb.ymax - bb.ymin) * 0.06) + 4;
  const region: Box = {
    xmin: Math.max(0, bb.xmin - pad), ymin: Math.max(0, bb.ymin - pad),
    xmax: Math.min(W, bb.xmax + pad), ymax: Math.min(H, bb.ymax + pad),
  };
  const rw = region.xmax - region.xmin, rh = region.ymax - region.ymin;

  // The item's own area, slightly grown, in crop coordinates.
  const ownCrop = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++)
    for (let x = 0; x < rw; x++) ownCrop[y * rw + x] = owned[(y + region.ymin) * W + (x + region.xmin)];
  const near = blurMask(ownCrop, rw, rh, Math.max(3, Math.round(Math.max(rw, rh) * 0.012)));

  let alpha: Uint8Array;
  const wholePhoto = rw * rh > W * H * 0.8;
  if (wholePhoto) {
    alpha = new Uint8Array(rw * rh);
    for (let y = 0; y < rh; y++)
      for (let x = 0; x < rw; x++) alpha[y * rw + x] = fullAlpha[(y + region.ymin) * W + (x + region.xmin)];
  } else {
    try {
      const r = await vision.removeBg(await toBlob(crop(src, region), "image/jpeg", 0.92));
      alpha = resizeMask(r.alpha, r.width, r.height, rw, rh);
    } catch {
      alpha = new Uint8Array(rw * rh);
      for (let y = 0; y < rh; y++)
        for (let x = 0; x < rw; x++) alpha[y * rw + x] = fullAlpha[(y + region.ymin) * W + (x + region.xmin)];
    }
  }
  for (let y = 0; y < rh; y++)
    for (let x = 0; x < rw; x++) {
      const i = y * rw + x, o = itemOf[(y + region.ymin) * W + (x + region.xmin)];
      if (!near[i] || (o && o !== me)) alpha[i] = 0;
    }
  return cutWithMask(src, region, alpha);
}

/** Clothes being worn by a person: segment each garment. */
async function worn(src: Canvas, photoIndex: number, step: Step): Promise<Candidate[]> {
  const W = src.width, H = src.height;
  step("Finding each piece of the outfit…");
  const masks = await vision.segment(await toBlob(src, "image/jpeg", 0.92));
  const groups = new Map<string, { category: CategoryId; mask: Uint8Array }>();
  for (const m of masks) {
    const info = m.label ? SEGMENT_LABELS[m.label] : undefined;
    if (!info) continue;
    const full = resizeMask(m.mask, m.width, m.height, W, H);
    const g = groups.get(info.name);
    if (g) for (let i = 0; i < full.length; i++) g.mask[i] = Math.max(g.mask[i], full[i]);
    else groups.set(info.name, { category: info.category, mask: full });
  }
  const out: Candidate[] = [];
  const full: Box = { xmin: 0, ymin: 0, xmax: W, ymax: H };
  for (const [name, g] of groups) {
    step(`Cleaning up the ${name}…`);
    const bin = new Uint8Array(g.mask.length);
    let area = 0;
    for (let i = 0; i < bin.length; i++) if (g.mask[i] > 127) { bin[i] = 255; area++; }
    if (area < W * H * 0.004) continue;
    const { labels, comps } = components(bin, W, H);
    const biggest = Math.max(...comps.map((c) => c.area));
    keepComponents(bin, W, H, labels, new Set(comps.filter((c) => c.area >= biggest * 0.1).map((c) => c.id)));
    const soft = blurMask(bin, W, H, 2);
    const cut = cutWithMask(src, full, soft);
    if (cut) out.push(await toCandidate(cut, name, g.category, photoIndex));
  }
  return out;
}

export async function processPhoto(file: Blob, mode: Mode, photoIndex: number, step: Step): Promise<Candidate[]> {
  step("Opening photo…");
  const src = await loadPhoto(file);
  return mode === "worn" ? worn(src, photoIndex, step) : laidOut(src, photoIndex, step);
}

/** No AI at all: the photo itself becomes the item (used if the models fail to load). */
export async function plainCandidate(file: Blob, photoIndex: number): Promise<Candidate> {
  const src = await loadPhoto(file, 1200);
  return toCandidate(src, "", "other", photoIndex, { straighten: false });
}

// ───────────────────────── studio look ─────────────────────────

/** Flatten a transparent cut-out onto white (what the generative model sees). */
export async function onWhite(cutout: Blob, side = 1024): Promise<Blob> {
  const bmp = await createImageBitmap(cutout);
  const [c, ctx] = makeCanvas(side, side);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, side, side);
  const s = Math.min((side * 0.86) / bmp.width, (side * 0.86) / bmp.height);
  ctx.drawImage(bmp, (side - bmp.width * s) / 2, (side - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
  return toBlob(c, "image/jpeg", 0.92);
}

/**
 * Take the AI-redrawn photo, cut it out and tidy it like any other item.
 * Edge pixels are cleaned of background colour (no halo) and shadows are removed.
 */
export async function cutoutFromStudio(img: Blob, { straighten = false } = {}): Promise<Blob> {
  const src = await loadPhoto(img, 1200);
  const W = src.width, H = src.height;
  const ctx = src.getContext("2d", { willReadFrequently: true })!;
  const data = ctx.getImageData(0, 0, W, H);

  // Fast path: AI studio photos have a plain backdrop, so a colour key cuts them out
  // instantly. If that can't be trusted, use the careful on-device model.
  const key = keyMatte(data.data, W, H);
  let alpha: Uint8Array = key.alpha;
  if (!key.ok) {
    try {
      alpha = await removeBgFull(src);
    } catch {
      /* keep the colour-key result */
    }
  }
  const { labels, comps } = components(alpha, W, H);
  if (comps.length) {
    const biggest = comps.reduce((a, b) => (b.area > a.area ? b : a));
    // keep the main piece plus other real parts (the other shoe or earring, pieces of a thin chain), not specks
    const keep = new Set(comps.filter((c) => c.area >= Math.max(biggest.area * 0.03, 40)).map((c) => c.id));
    keepComponents(alpha, W, H, labels, keep);
  }
  decontaminate(data.data, alpha, W, H);
  ctx.putImageData(data, 0, 0);
  const cut = cutWithMask(src, { xmin: 0, ymin: 0, xmax: W, ymax: H }, alpha) ?? src;
  const { canvas } = finishItem(cut, { straighten, enhance: false });
  return encodeCutout(canvas);
}

// ───────────────────────── AI (Gemini) pipeline ─────────────────────────

/** Fallback when a redraw isn't possible: cut the item out of the original photo by its box. */
async function cutFromBox(src: Canvas, box: number[]): Promise<Canvas | null> {
  const W = src.width, H = src.height;
  const [y0, x0, y1, x1] = box.map((v) => v / 1000);
  const bw = (x1 - x0) * W, bh = (y1 - y0) * H;
  const region: Box = {
    xmin: Math.max(0, Math.floor(x0 * W - bw * 0.06)), ymin: Math.max(0, Math.floor(y0 * H - bh * 0.06)),
    xmax: Math.min(W, Math.ceil(x1 * W + bw * 0.06)), ymax: Math.min(H, Math.ceil(y1 * H + bh * 0.06)),
  };
  const rw = region.xmax - region.xmin, rh = region.ymax - region.ymin;
  if (rw < 8 || rh < 8) return null;
  const r = await vision.removeBg(await toBlob(crop(src, region), "image/jpeg", 0.92));
  const alpha = resizeMask(r.alpha, r.width, r.height, rw, rh);
  const { labels, comps } = components(alpha, rw, rh);
  if (comps.length) {
    const biggest = comps.reduce((a, b) => (b.area > a.area ? b : a));
    keepComponents(alpha, rw, rh, labels, new Set([biggest.id]));
  }
  return cutWithMask(src, region, alpha);
}

function boxOnly(src: Canvas, box?: number[] | null): Canvas | null {
  if (!box || box.length !== 4) return null;
  const W = src.width, H = src.height;
  const [y0, x0, y1, x1] = box.map((v) => v / 1000);
  const region: Box = { xmin: Math.max(0, Math.floor(x0 * W)), ymin: Math.max(0, Math.floor(y0 * H)), xmax: Math.min(W, Math.ceil(x1 * W)), ymax: Math.min(H, Math.ceil(y1 * H)) };
  return region.xmax - region.xmin < 8 || region.ymax - region.ymin < 8 ? null : crop(src, region);
}

const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Gemini finds and describes each item, then Nano Banana redraws each one as a flat,
 * wrinkle-free product photo. Throws if the photo can't be analysed (caller falls back).
 */
export type AiProgress = {
  /** Called once Gemini has found the items: placeholders to show straight away. */
  onFound?: (placeholders: Candidate[]) => void;
  /** Called as each item's studio photo is ready. */
  onReady?: (c: Candidate) => void;
  /** Only find the pieces: each comes back as a draft (a crop of the photo) whose studio
   *  photo is made later with `make`, once the person has checked it. Nothing is redrawn yet. */
  drafts?: boolean;
};

export async function processPhotoAI(file: Blob, mode: Mode, photoIndex: number, step: Step, token: string, progress: AiProgress = {}): Promise<Candidate[]> {
  step("Opening photo…");
  const src = await loadPhoto(file);
  const photo = await toBlob(src, "image/jpeg", 0.9);

  step("Looking at your photo…");
  const items: AiItem[] = await aiAnalyze(photo, mode, token);
  if (!items.length) throw new AiError("No clothes found in this photo.");

  const keys = items.map(() => crypto.randomUUID());
  let done = 0;
  const total = items.length;

  if (progress.drafts) {
    step("Cropping the pieces…");
    return Promise.all(items.map(async (item, i) => {
      const crop = boxOnly(src, item.box_2d) ?? src;
      const preview = await toBlob(shrinkTo(crop, 700), "image/jpeg", 0.88);
      return {
        ...placeholderFor(item, keys[i], photoIndex), pending: false, draft: true,
        cutout: preview, url: URL.createObjectURL(preview), colorHex: await centreHex(crop),
        make: (edits: Edits) => makeOne(item, keys[i], edits),
      };
    }));
  }

  progress.onFound?.(items.map((item, i) => placeholderFor(item, keys[i], photoIndex)));

  step(total > 1 ? `Making studio photos of ${total} items…` : "Making a studio photo…");

  async function makeOne(item: AiItem, key: string, edits?: Edits): Promise<Candidate> {
    const category = edits?.category ?? (["top", "bottom", "dress", "outerwear", "shoes", "bag", "jewelry", "accessory"].includes(item.category) ? item.category : "other") as CategoryId;
    const base = {
      key,
      name: edits?.name.trim() || capFirst(item.name),
      category,
      color: item.color.toLowerCase(),
      seasons: (item.seasons ?? []).filter((x) => ["spring", "summer", "autumn", "winter"].includes(x)),
      include: item.fully_visible !== false,
      photoIndex,
      brand: item.brand ?? undefined,
      brandEvidence: item.brand_evidence ?? undefined,
      size: item.size ?? undefined,
      material: item.material ?? undefined,
      pattern: item.pattern ?? undefined,
      formality: item.formality ?? undefined,
      tags: (item.tags ?? []).slice(0, 6),
      aiDescription: item.description,
      backdrop: item.backdrop,
      facing: item.facing ?? undefined,
      fit: item.fit,
    };
    // drawn as the card says (a name changed to "…dupatta" is drawn as a dupatta)
    const redo = async (e: Edits | undefined = edits) => {
      const cutout = await cutoutFromStudio(await aiRedraw(photo, e ? { ...item, name: e.name, category: e.category } : item, token));
      return { cutout, url: URL.createObjectURL(cutout) };
    };
    let cand: Candidate;
    try {
      const { cutout, url } = await redo();
      const hex = await hexOf(cutout);
      cand = { ...base, cutout, url, colorHex: hex, redo };
    } catch (err) {
      // Budget used up or the redraw failed: cut it from the original photo instead.
      // (if even the background remover can't load, at least crop to the piece, not the whole photo)
      const cut = await cutFromBox(src, item.box_2d).catch(() => null) ?? boxOnly(src, item.box_2d);
      const { canvas, color } = finishItem(cut ?? src, { straighten: Boolean(cut) });
      const cutout = await encodeCutout(canvas);
      cand = {
        ...base, cutout, url: URL.createObjectURL(cutout), colorHex: color.hex,
        redo: (err as AiError)?.code === "budget" ? undefined : redo,
        note: (err as Error)?.message ? `Studio photo not made: ${(err as Error).message}` : undefined,
      };
    }
    done++;
    if (!progress.drafts && total > 1 && done < total) step(`Making studio photos… ${done} of ${total} done`);
    progress.onReady?.(cand);
    return cand;
  }

  // Up to 6 redraws at a time (they run on Google's servers).
  const out: Candidate[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await makeOne(items[i], keys[i]);
    }
  }));
  return out;
}

const EMPTY = new Blob();

/** What we know about an item before its studio photo is ready. */
function placeholderFor(item: AiItem, key: string, photoIndex: number): Candidate {
  const category = (["top", "bottom", "dress", "outerwear", "shoes", "bag", "jewelry", "accessory"].includes(item.category) ? item.category : "other") as CategoryId;
  return {
    key, name: capFirst(item.name), category, color: item.color.toLowerCase(), colorHex: "#cccccc",
    seasons: (item.seasons ?? []).filter((x) => ["spring", "summer", "autumn", "winter"].includes(x)),
    cutout: EMPTY, url: "", include: item.fully_visible !== false, photoIndex, pending: true,
    brand: item.brand ?? undefined, brandEvidence: item.brand_evidence ?? undefined, size: item.size ?? undefined,
    material: item.material ?? undefined, pattern: item.pattern ?? undefined, formality: item.formality ?? undefined,
    tags: (item.tags ?? []).slice(0, 6), aiDescription: item.description, backdrop: item.backdrop,
    facing: item.facing ?? undefined, fit: item.fit,
  };
}

/** A canvas scaled down so its longer side is at most `max` px. */
function shrinkTo(src: Canvas, max: number): Canvas {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  if (k === 1) return src;
  const [c, ctx] = makeCanvas(Math.round(src.width * k), Math.round(src.height * k));
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** The main colour of the middle of a crop (its edges are mostly background). */
async function centreHex(src: Canvas) {
  const w = src.width, h = src.height;
  const [, ctx] = makeCanvas(100, 100);
  ctx.drawImage(src, w * 0.25, h * 0.25, w * 0.5, h * 0.5, 0, 0, 100, 100);
  return dominantColor(ctx.getImageData(0, 0, 100, 100).data).hex;
}

async function hexOf(cutout: Blob) {
  const bmp = await createImageBitmap(cutout);
  const [c, ctx] = makeCanvas(Math.min(200, bmp.width), Math.min(200, bmp.height));
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return dominantColor(ctx.getImageData(0, 0, c.width, c.height).data).hex;
}

// ───────────────────────── back side ─────────────────────────

export type BackSide = { cutout: Blob; url: string; original: Blob };

/**
 * Make the cut-out of an item's back from a photo of the back. With AI: redrawn like the
 * front (same style and backdrop). Without: cut out on the device.
 */
export async function makeBackCutout(
  file: Blob,
  item: { description: string; color: string; category: string; backdrop?: string; fit?: string },
  token?: string,
): Promise<BackSide> {
  const src = await loadPhoto(file);
  const original = await toBlob(src, "image/jpeg", 0.88);
  let cutout: Blob;
  if (token) {
    const img = await aiRedraw(original, { ...item, box_2d: null, side: "back" }, token);
    cutout = await cutoutFromStudio(img);
  } else {
    const found = await processPhoto(file, "laid", 0, () => {});
    if (!found.length) throw new Error("Couldn't find the item in that photo.");
    // results come most-confident / largest first
    cutout = found[0].cutout;
    found.forEach((c) => URL.revokeObjectURL(c.url));
  }
  return { cutout, url: URL.createObjectURL(cutout), original };
}
