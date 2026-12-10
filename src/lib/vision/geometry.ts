// Pure image math (no DOM), used by the photo pipeline. Runs in Node too, for tests.

export type Box = { xmin: number; ymin: number; xmax: number; ymax: number };

export const boxArea = (b: Box) => Math.max(0, b.xmax - b.xmin) * Math.max(0, b.ymax - b.ymin);

export function intersection(a: Box, b: Box) {
  return boxArea({
    xmin: Math.max(a.xmin, b.xmin),
    ymin: Math.max(a.ymin, b.ymin),
    xmax: Math.min(a.xmax, b.xmax),
    ymax: Math.min(a.ymax, b.ymax),
  });
}

export const iou = (a: Box, b: Box) => {
  const i = intersection(a, b);
  return i / (boxArea(a) + boxArea(b) - i || 1);
};

/**
 * Clean up raw detections: drop tiny boxes, class-agnostic NMS, and remove
 * boxes that sit almost entirely inside a bigger, similarly-confident box
 * (e.g. a "pocket" detected as a bag inside a jacket).
 */
export function filterDetections<T extends { score: number; box: Box }>(
  dets: T[],
  imgW: number,
  imgH: number,
  { minAreaFrac = 0.012, iouThresh = 0.45, containFrac = 0.8, maxItems = 8 } = {},
): T[] {
  const imgArea = imgW * imgH;
  const sorted = dets
    .map((d) => ({
      ...d,
      box: {
        xmin: Math.max(0, d.box.xmin),
        ymin: Math.max(0, d.box.ymin),
        xmax: Math.min(imgW, d.box.xmax),
        ymax: Math.min(imgH, d.box.ymax),
      },
    }))
    .filter((d) => boxArea(d.box) >= imgArea * minAreaFrac)
    .sort((a, b) => b.score - a.score);

  const kept: T[] = [];
  for (const d of sorted) {
    if (kept.some((k) => iou(k.box, d.box) > iouThresh)) continue;
    kept.push(d);
  }
  const final = kept.filter((d) => {
    const a = boxArea(d.box);
    return !kept.some(
      (o) => o !== d && boxArea(o.box) > a && intersection(o.box, d.box) / a > containFrac && o.score >= d.score * 0.6,
    );
  });
  return final.slice(0, maxItems);
}

/** 4-connected component labelling of a binary mask (value > threshold). */
export function components(mask: Uint8Array, w: number, h: number, threshold = 127) {
  const labels = new Int32Array(w * h);
  const comps: { id: number; area: number; box: Box }[] = [];
  const stack = new Int32Array(w * h);
  let next = 1;
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] <= threshold || labels[start]) continue;
    const id = next++;
    let sp = 0;
    stack[sp++] = start;
    labels[start] = id;
    let area = 0, xmin = w, ymin = h, xmax = 0, ymax = 0;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p / w) | 0;
      area++;
      if (x < xmin) xmin = x; if (x > xmax) xmax = x;
      if (y < ymin) ymin = y; if (y > ymax) ymax = y;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of nb) {
        if (q >= 0 && !labels[q] && mask[q] > threshold) {
          labels[q] = id;
          stack[sp++] = q;
        }
      }
    }
    comps.push({ id, area, box: { xmin, ymin, xmax: xmax + 1, ymax: ymax + 1 } });
  }
  return { labels, comps };
}

/** Keep only the given component ids in an alpha mask (in place). */
export function keepComponents(alpha: Uint8Array, w: number, h: number, labels: Int32Array, keep: Set<number>) {
  // Soft edge pixels next to a kept component survive; everything else is cleared.
  const bin = new Uint8Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) if (labels[i] && keep.has(labels[i])) bin[i] = 255;
  const near = blurMask(bin, w, h, 3);
  for (let i = 0; i < alpha.length; i++) if (!near[i]) alpha[i] = 0;
}

/** Monotone-chain convex hull. */
export function convexHull(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts.slice();
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/**
 * Angle (degrees) to rotate the garment by so it sits square: the rotation
 * within ±maxDeg that gives the smallest upright bounding box.
 * Returns 0 when the improvement is negligible.
 */
export function straightenAngle(alpha: Uint8Array, w: number, h: number, maxDeg = 35): number {
  let count = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i] > 127) count++;
  if (count < 50) return 0;
  const step = Math.max(1, Math.floor(Math.sqrt(count / 6000)));
  const pts: [number, number][] = [];
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) if (alpha[y * w + x] > 127) pts.push([x, y]);
  const hull = convexHull(pts);
  if (hull.length < 3) return 0;

  const areaAt = (deg: number) => {
    const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of hull) {
      const rx = x * c - y * s, ry = x * s + y * c;
      if (rx < x0) x0 = rx; if (rx > x1) x1 = rx;
      if (ry < y0) y0 = ry; if (ry > y1) y1 = ry;
    }
    return (x1 - x0) * (y1 - y0);
  };

  let best = 0, bestArea = areaAt(0);
  for (let d = -maxDeg; d <= maxDeg; d += 1) {
    const a = areaAt(d);
    if (a < bestArea - 1e-6) { bestArea = a; best = d; }
  }
  for (let d = best - 1; d <= best + 1; d += 0.25) {
    const a = areaAt(d);
    if (a < bestArea - 1e-6) { bestArea = a; best = d; }
  }
  const gain = 1 - bestArea / areaAt(0);
  if (Math.abs(best) < 1.5 || gain < 0.03) return 0;
  return best;
}

/** Separable box blur of a mask (softens jagged edges). */
export function blurMask(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return m;
  const tmp = new Float32Array(w * h), out = new Uint8Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += m[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / n;
      acc += m[y * w + Math.min(w - 1, x + r + 1)] - m[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = Math.round(acc / n);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/** Bilinear resize of a 1-channel mask. */
export function resizeMask(m: Uint8Array, w: number, h: number, tw: number, th: number): Uint8Array {
  if (w === tw && h === th) return m;
  const out = new Uint8Array(tw * th);
  const sx = w / tw, sy = h / th;
  for (let y = 0; y < th; y++) {
    const fy = Math.min(h - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), dy = fy - y0;
    for (let x = 0; x < tw; x++) {
      const fx = Math.min(w - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), dx = fx - x0;
      const v =
        m[y0 * w + x0] * (1 - dx) * (1 - dy) + m[y0 * w + x1] * dx * (1 - dy) +
        m[y1 * w + x0] * (1 - dx) * dy + m[y1 * w + x1] * dx * dy;
      out[y * tw + x] = Math.round(v);
    }
  }
  return out;
}

/**
 * Gentle auto-contrast on visible pixels only. Stretches luminance between
 * the 1st and 99th percentile, blended at `strength`, preserving hue.
 */
export function autoLevels(rgba: Uint8ClampedArray, strength = 0.35) {
  // Only fully opaque (interior) pixels decide the range, so soft edges
  // blended with the old background can't skew it.
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 250) continue;
    hist[(rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114) | 0]++;
    n++;
  }
  if (n < 100) return;
  const pct = (p: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * p) return v; }
    return 255;
  };
  const lo = pct(0.01), hi = pct(0.99);
  // Flat single-colour garments or already well-exposed photos: leave alone.
  if (hi - lo < 60 || (lo < 10 && hi > 245)) return;
  const scale = 255 / (hi - lo);
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const L = rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
    const target = Math.min(255, Math.max(0, (L - lo) * scale));
    // Scale brightness only (keeps hue and saturation), blended gently.
    const k = 1 + ((L > 0 ? target / L : 1) - 1) * strength;
    rgba[i] = rgba[i] * k; rgba[i + 1] = rgba[i + 1] * k; rgba[i + 2] = rgba[i + 2] * k;
  }
}

// ── Colour naming ──
const PALETTE: [string, number, number, number][] = [
  ["black", 20, 20, 22], ["charcoal", 60, 62, 66], ["grey", 128, 128, 130], ["light grey", 195, 195, 197],
  ["white", 245, 245, 242], ["cream", 238, 228, 205], ["beige", 214, 194, 160], ["camel", 190, 145, 95],
  ["brown", 110, 72, 45], ["navy", 30, 40, 80], ["blue", 45, 90, 190], ["light blue", 150, 190, 230],
  ["denim", 75, 105, 145], ["teal", 30, 120, 125], ["green", 50, 130, 70], ["olive", 110, 110, 55],
  ["khaki", 170, 160, 110], ["yellow", 240, 205, 60], ["mustard", 200, 155, 40], ["orange", 235, 125, 45],
  ["red", 200, 40, 45], ["burgundy", 115, 30, 45], ["pink", 240, 160, 185], ["hot pink", 225, 60, 140],
  ["lilac", 195, 165, 215], ["purple", 110, 60, 150],
];

function toLab(r: number, g: number, b: number) {
  const f = (c: number) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))];
}
const PALETTE_LAB = PALETTE.map(([name, r, g, b]) => ({ name, lab: toLab(r, g, b) }));

export function nameColor(r: number, g: number, b: number) {
  const [L, A, B] = toLab(r, g, b);
  let best = PALETTE_LAB[0], bd = Infinity;
  for (const p of PALETTE_LAB) {
    const d = (p.lab[0] - L) ** 2 + (p.lab[1] - A) ** 2 + (p.lab[2] - B) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  return best.name;
}

const hex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** Dominant colour of visible pixels via small k-means. */
export function dominantColor(rgba: Uint8ClampedArray, k = 3): { name: string; hex: string } {
  const samples: number[][] = [];
  const total = rgba.length / 4;
  const stride = Math.max(1, Math.floor(total / 4000));
  for (let p = 0; p < total; p += stride) {
    const i = p * 4;
    if (rgba[i + 3] > 200) samples.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
  }
  if (!samples.length) return { name: "grey", hex: "#808080" };
  let centers = Array.from({ length: Math.min(k, samples.length) }, (_, j) =>
    samples[Math.floor(((j + 0.5) * samples.length) / Math.min(k, samples.length))].slice());
  let counts = new Array(centers.length).fill(0);
  for (let iter = 0; iter < 10; iter++) {
    const sums = centers.map(() => [0, 0, 0]);
    counts = new Array(centers.length).fill(0);
    for (const s of samples) {
      let bi = 0, bd = Infinity;
      centers.forEach((c, j) => {
        const d = (c[0] - s[0]) ** 2 + (c[1] - s[1]) ** 2 + (c[2] - s[2]) ** 2;
        if (d < bd) { bd = d; bi = j; }
      });
      counts[bi]++;
      sums[bi][0] += s[0]; sums[bi][1] += s[1]; sums[bi][2] += s[2];
    }
    centers = centers.map((c, j) => (counts[j] ? sums[j].map((v) => v / counts[j]) : c));
  }
  const top = counts.indexOf(Math.max(...counts));
  const [r, g, b] = centers[top];
  return { name: nameColor(r, g, b), hex: hex(r, g, b) };
}
