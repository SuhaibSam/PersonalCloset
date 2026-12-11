// Cutting an item out of an AI studio photo (plain, known background) cleanly:
// no background-coloured halo on the edges and no leftover shadows.
// Pure functions on RGBA arrays (no DOM), so they can be tested in Node.

export type RGB = [number, number, number];

const distRGB = (d: Uint8ClampedArray, p: number, c: RGB) => {
  const r = d[p * 4] - c[0], g = d[p * 4 + 1] - c[1], b = d[p * 4 + 2] - c[2];
  return Math.sqrt(r * r + g * g + b * b);
};

/** Background colour (median of the border) and how much it varies (noise). */
export function estimateBackground(d: Uint8ClampedArray, W: number, H: number) {
  const border: number[] = [];
  const sx = Math.max(1, Math.floor(W / 300)), sy = Math.max(1, Math.floor(H / 300));
  for (let x = 0; x < W; x += sx) border.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y += sy) border.push(y * W, y * W + W - 1);
  const med = (a: number[]) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const bg = [0, 1, 2].map((c) => med(border.map((p) => d[p * 4 + c]))) as RGB;
  const bd = border.map((p) => distRGB(d, p, bg)).sort((a, b) => a - b);
  const noise = bd[Math.floor(bd.length * 0.9)];
  const tol = Math.min(28, Math.max(8, noise * 1.5 + 6));
  const uniform = bd[Math.floor(bd.length * 0.97)] <= tol * 1.5;
  return { bg, tol, uniform };
}

/**
 * Pixels that are clearly the backdrop's colour even if lighter or darker: for a coloured
 * backdrop the same hue and still vivid; for white, near-white; for charcoal, near it.
 */
function backdropLike(bg: RGB) {
  const m = (bg[0] + bg[1] + bg[2]) / 3;
  const cv = [bg[0] - m, bg[1] - m, bg[2] - m], cn = Math.hypot(cv[0], cv[1], cv[2]);
  if (cn > 40) {
    return (d: Uint8ClampedArray, p: number) => {
      const r = d[p * 4], g = d[p * 4 + 1], b = d[p * 4 + 2], mm = (r + g + b) / 3;
      const v0 = r - mm, v1 = g - mm, v2 = b - mm, vn = Math.hypot(v0, v1, v2);
      return vn > cn * 0.6 && (v0 * cv[0] + v1 * cv[1] + v2 * cv[2]) / (vn * cn) > 0.95;
    };
  }
  if (m > 200) return (d: Uint8ClampedArray, p: number) => {
    const r = d[p * 4], g = d[p * 4 + 1], b = d[p * 4 + 2];
    return Math.min(r, g, b) > 228 && Math.max(r, g, b) - Math.min(r, g, b) < 14;
  };
  return (d: Uint8ClampedArray, p: number) => distRGB(d, p, bg) < 12;
}

/** A pixel that looks like a shadow on the background: the same colour, just darker (C ≈ k·B). */
function shadowLike(d: Uint8ClampedArray, p: number, bg: RGB) {
  const bb = bg[0] * bg[0] + bg[1] * bg[1] + bg[2] * bg[2];
  if (bb < 60 * 60) return false; // can't tell shadows apart on a near-black backdrop
  const c0 = d[p * 4], c1 = d[p * 4 + 1], c2 = d[p * 4 + 2];
  const k = (c0 * bg[0] + c1 * bg[1] + c2 * bg[2]) / bb;
  if (k < 0.45 || k > 1.02) return false;
  const r0 = c0 - k * bg[0], r1 = c1 - k * bg[1], r2 = c2 - k * bg[2];
  return Math.sqrt(r0 * r0 + r1 * r1 + r2 * r2) < 10 + 0.05 * Math.sqrt(bb);
}

/**
 * Colour-key matte: flood-fill the background (and any shadow on it) from the edges,
 * then give edge pixels partial transparency by how much background is mixed in.
 * `ok` is false when the result shouldn't be trusted (garment colours too close to the backdrop).
 */
export function keyMatte(d: Uint8ClampedArray, W: number, H: number) {
  const { bg, tol, uniform } = estimateBackground(d, W, H);
  const N = W * H;
  const isBg = new Uint8Array(N);
  const stack: number[] = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const p = stack.pop()!;
    if (isBg[p]) continue;
    const dd = distRGB(d, p, bg);
    if (!(dd < tol || (dd < 150 && shadowLike(d, p, bg)))) continue;
    isBg[p] = 1;
    const x = p % W, y = (p / W) | 0;
    if (x > 0) stack.push(p - 1); if (x < W - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - W); if (y < H - 1) stack.push(p + W);
  }

  // Enclosed gaps: backdrop showing through a gap the fill from the edges couldn't reach,
  // e.g. between the legs above where they touch, or between an arm and the body. There the
  // backdrop is often shaded or lit differently, so it isn't the exact backdrop colour, but it
  // is still clearly that hue (blue, green, magenta) or, on white, still white. The backdrop is
  // chosen not to appear on the item, so a patch like that inside it is a hole.
  const like = backdropLike(bg);
  const seen = new Uint8Array(N);
  const holes: number[][] = [];
  let holeArea = 0, fgArea = 0;
  for (let p = 0; p < N; p++) if (!isBg[p]) fgArea++;
  for (let s0 = 0; s0 < N; s0++) {
    if (isBg[s0] || seen[s0] || !like(d, s0)) continue;
    const comp: number[] = [];
    stack.push(s0);
    while (stack.length) {
      const p = stack.pop()!;
      if (seen[p] || isBg[p] || !like(d, p)) continue;
      seen[p] = 1;
      comp.push(p);
      const x = p % W, y = (p / W) | 0;
      if (x > 0) stack.push(p - 1); if (x < W - 1) stack.push(p + 1);
      if (y > 0) stack.push(p - W); if (y < H - 1) stack.push(p + W);
    }
    if (comp.length >= 12) { holes.push(comp); holeArea += comp.length; }
  }
  // (if "holes" would be a big part of the item, the backdrop wasn't a good choice: leave it)
  if (holeArea < fgArea * 0.06) for (const c of holes) for (const p of c) isBg[p] = 1;

  // Distance (in pixels, up to BAND) of each item pixel from the background.
  const BAND = 6; // soft edges of AI renders can span several pixels
  const ring = new Uint8Array(N).fill(255);
  let frontier: number[] = [];
  for (let p = 0; p < N; p++) if (isBg[p]) { ring[p] = 0; frontier.push(p); }
  for (let r = 1; r <= BAND; r++) {
    const next: number[] = [];
    for (const p of frontier) {
      const x = p % W, y = (p / W) | 0;
      const nb = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
      for (const q of nb) if (q >= 0 && ring[q] === 255) { ring[q] = r; next.push(q); }
    }
    frontier = next;
  }

  // Edge pixels borrow the colour of the nearest solid interior pixel; alpha = how much of
  // that colour (vs. background) is in the pixel.
  const src = nearestInterior(W, H, (p) => ring[p] === 255, (p) => ring[p] > 0 && ring[p] <= BAND);
  const alpha = new Uint8Array(N);
  const fgDist: number[] = [];
  let fg = 0;
  for (let p = 0; p < N; p++) {
    if (isBg[p]) continue;
    fg++;
    if (ring[p] === 255) {
      alpha[p] = 255;
      if ((p & 15) === 0) fgDist.push(distRGB(d, p, bg));
      continue;
    }
    const s = src[p];
    if (s < 0) { alpha[p] = 255; continue; }
    const ref = distRGB(d, s, bg);
    const a = ref < tol * 2 ? 1 : Math.min(1, distRGB(d, p, bg) / ref);
    alpha[p] = Math.round(a * 255);
  }
  fgDist.sort((a, b) => a - b);
  const frac = fg / N;
  const closest = fgDist.length ? fgDist[Math.floor(fgDist.length * 0.05)] : 0;
  const ok = uniform && frac > 0.02 && frac < 0.92 && closest > Math.max(tol * 2.5, 45);
  return { alpha, ok, bg };
}

/**
 * Multi-source search: for each pixel where `want(p)`, the index of the nearest pixel where
 * `solid(p)` (or -1 if none within a few pixels).
 */
function nearestInterior(W: number, H: number, solid: (p: number) => boolean, want: (p: number) => boolean, maxSteps = 10) {
  const N = W * H;
  const src = new Int32Array(N).fill(-1);
  let frontier: number[] = [];
  for (let p = 0; p < N; p++) if (solid(p)) { src[p] = p; frontier.push(p); }
  for (let step = 0; step < maxSteps && frontier.length; step++) {
    const next: number[] = [];
    for (const p of frontier) {
      const x = p % W, y = (p / W) | 0;
      const nb = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
      for (const q of nb) if (q >= 0 && src[q] < 0 && want(q)) { src[q] = src[p]; next.push(q); }
    }
    frontier = next;
  }
  return src;
}

/**
 * Remove background colour from semi-transparent edge pixels (the "halo"): each such
 * pixel takes the colour of the nearest fully opaque pixel of the item. Works for any
 * alpha matte (colour key or the on-device model). Modifies `d` in place.
 */
export function decontaminate(d: Uint8ClampedArray, alpha: Uint8Array, W: number, H: number) {
  const src = nearestInterior(W, H, (p) => alpha[p] >= 250, (p) => alpha[p] > 0 && alpha[p] < 250);
  for (let p = 0; p < W * H; p++) {
    const s = src[p];
    if (s < 0 || s === p) continue;
    d[p * 4] = d[s * 4]; d[p * 4 + 1] = d[s * 4 + 1]; d[p * 4 + 2] = d[s * 4 + 2];
  }
}

/** Ask-for-backdrop options (the analysis picks the one that contrasts with every colour on the item). */
export const BACKDROPS: Record<string, string> = {
  white: "pure white (#ffffff)",
  charcoal: "dark charcoal grey (#4a4a4a)",
  green: "saturated green (#1faa59)",
  blue: "saturated blue (#1e6fd9)",
  magenta: "saturated magenta (#d6247e)",
};
