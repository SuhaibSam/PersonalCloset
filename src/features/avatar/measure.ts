"use client";

import { fetchPhoto, photoLinkFailed } from "@/lib/photos";

// Reads an item's cut-out (transparent PNG/WebP) to find where the item actually is
// in the picture, and how wide it is at a given height (e.g. a shirt's hem, a waistband).

export type Measure = {
  w: number; // image size (px)
  h: number;
  box: { x0: number; y0: number; x1: number; y1: number }; // item bounds (px)
  /** Left/right edge (px) of the solid run through the item's centre at a fraction of its height. */
  runAt: (fy: number) => { l: number; r: number };
  /** First height (px, from the top of the image) where the item is at least `w` px wide edge to edge. */
  firstRowWider: (w: number) => number | null;
  /** Edge-to-edge width (px) of the row at height `y` px. */
  rowWidthAt: (y: number) => number;
  /** The solid runs (left/right px) in the row at height `y` px, left to right. */
  runsAt: (y: number) => { l: number; r: number }[];
  /**
   * Like runsAt, but near-white pixels count as empty too: finds a hijab's face opening
   * even when the photo filled it with white instead of leaving it see-through.
   */
  darkRunsAt: (y: number) => { l: number; r: number }[];
  /** Lowest solid point (px) in the column at `x` px, or null if the column is empty. */
  bottomAt: (x: number) => number | null;
  /** Where the first stretch of fabric from the top ends (px) in the column at `x` px, counting
   *  sheer fabric too, or null if the column is empty. (A dupatta's V band: where it ends.) */
  firstRunEnd: (x: number) => number | null;
};

const cache = new Map<string, Promise<Measure | null>>();

export function measure(key: string, url: string): Promise<Measure | null> {
  // try-on pieces reuse names like "try:0" from one try to the next: key those by the picture too
  const k = key.startsWith("try:") ? `${key}|${url}` : key;
  if (!cache.has(k)) {
    cache.set(k, load(url).catch(() => {
      // Couldn't download it (e.g. an old link to a copy that was moved): don't remember the
      // failure, so a fresh link gets measured, and ask for one.
      cache.delete(k);
      if (!key.startsWith("try:")) photoLinkFailed(key);
      return null;
    }));
  }
  return cache.get(k)!;
}

async function load(url: string): Promise<Measure | null> {
  const r = await fetchPhoto(url); // fresh, not a thumbnail's cached copy (see fetchPhoto)
  if (!r.ok) throw new Error(`photo ${r.status}`);
  const blob = await r.blob();
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const W = Math.max(1, Math.round(bmp.width * scale)), H = Math.max(1, Math.round(bmp.height * scale));
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const solid = (x: number, y: number) => d[(y * W + x) * 4 + 3] > 96;
  const light = (x: number, y: number) => { const i = (y * W + x) * 4; return d[i] > 232 && d[i + 1] > 232 && d[i + 2] > 232; };

  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (solid(x, y)) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const k = 1 / scale;
  const cxm = Math.round((x0 + x1) / 2);

  const runAt = (fy: number) => {
    const y = Math.min(y1, Math.max(y0, Math.round(y0 + (y1 - y0) * fy)));
    let sx = cxm;
    if (!solid(sx, y)) {
      // centre is a gap (e.g. between trouser legs): use the full width of this row
      let l = x1, r = x0;
      for (let x = x0; x <= x1; x++) if (solid(x, y)) { if (x < l) l = x; if (x > r) r = x; }
      return r < l ? { l: x0 * k, r: x1 * k } : { l: l * k, r: (r + 1) * k };
    }
    let l = sx, r = sx;
    while (l > x0 && solid(l - 1, y)) l--;
    while (r < x1 && solid(r + 1, y)) r++;
    return { l: l * k, r: (r + 1) * k };
  };

  // full edge-to-edge width of each row
  const rowW = new Float32Array(H);
  for (let y = y0; y <= y1; y++) {
    let l = -1, r = -1;
    for (let x = x0; x <= x1; x++) if (solid(x, y)) { if (l < 0) l = x; r = x; }
    rowW[y] = l < 0 ? 0 : (r - l + 1) * k;
  }
  const firstRowWider = (w: number) => {
    for (let y = y0; y <= y1; y++) if (rowW[y] >= w) return y * k;
    return null;
  };

  const rowWidthAt = (yPx: number) => rowW[Math.min(y1, Math.max(y0, Math.round(yPx * scale)))];

  const runsAt = (yPx: number) => {
    const y = Math.min(y1, Math.max(y0, Math.round(yPx * scale)));
    const out: { l: number; r: number }[] = [];
    let l = -1;
    for (let x = x0; x <= x1 + 1; x++) {
      const on = x <= x1 && solid(x, y);
      if (on && l < 0) l = x;
      if (!on && l >= 0) { if (x - l >= 2) out.push({ l: l * k, r: x * k }); l = -1; }
    }
    return out;
  };

  const darkRunsAt = (yPx: number) => {
    const y = Math.min(y1, Math.max(y0, Math.round(yPx * scale)));
    const out: { l: number; r: number }[] = [];
    let l = -1;
    for (let x = x0; x <= x1 + 1; x++) {
      const on = x <= x1 && solid(x, y) && !light(x, y);
      if (on && l < 0) l = x;
      if (!on && l >= 0) { if (x - l >= 2) out.push({ l: l * k, r: x * k }); l = -1; }
    }
    return out;
  };

  const colBottom = new Int32Array(W).fill(-1);
  for (let x = x0; x <= x1; x++) for (let y = y1; y >= y0; y--) if (solid(x, y)) { colBottom[x] = y; break; }
  const bottomAt = (xPx: number) => {
    const x = Math.min(x1, Math.max(x0, Math.round(xPx * scale)));
    return colBottom[x] < 0 ? null : (colBottom[x] + 1) * k;
  };

  const faint = (x: number, y: number) => d[(y * W + x) * 4 + 3] > 24;
  const firstRunEnd = (xPx: number) => {
    const x = Math.min(x1, Math.max(x0, Math.round(xPx * scale)));
    let y = y0;
    while (y <= y1 && !faint(x, y)) y++;
    if (y > y1) return null;
    while (y <= y1 && faint(x, y)) y++;
    return y * k;
  };

  return { w: bmp.width, h: bmp.height, box: { x0: x0 * k, y0: y0 * k, x1: (x1 + 1) * k, y1: (y1 + 1) * k }, runAt, firstRowWider, rowWidthAt, runsAt, darkRunsAt, bottomAt, firstRunEnd };
}
