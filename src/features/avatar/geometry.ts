// Body geometry of the mannequin, in an SVG space 400 wide × 1000 tall (centre x = 200).
// Everything the dressing rules need (shoulder line, waist, wrists…) comes from here.

import type { AvatarSettings } from "./config";

export type Pt = { x: number; y: number };

export type Body = {
  cx: number;
  head: { cx: number; cy: number; rx: number; ry: number; top: number };
  neck: { half: number; top: number; bottom: number };
  shoulderY: number;
  half: { shoulder: number; chest: number; waist: number; hip: number };
  y: { armpit: number; waist: number; hip: number; crotch: number; knee: number; ankle: number; sole: number };
  arm: { L: Pt[]; R: Pt[]; upper: number; fore: number; angle: number }; // L = viewer's left
  hand: { L: Pt; R: Pt; rx: number; ry: number };
  leg: { L: Pt[]; R: Pt[]; thigh: number; calf: number };
  foot: { L: Pt; R: Pt; rx: number; ry: number };
  ears: { L: Pt; R: Pt };
};

const BUILD = { slim: 0.92, regular: 1, broad: 1.1 } as const;

/** Units per cm: vertical (KY) and horizontal (KX). Realistic human proportions, very slightly elongated. */
export const KY = 5.0;
export const KX = 4.6;

export function bodyFor(s: AvatarSettings): Body {
  const m = s.gender === "male";
  const b = BUILD[s.build] ?? 1;
  const cx = 200, top = 40;
  const Y = (cm: number) => top + cm * KY; // distance from the top of the head
  const X = (cm: number) => cm * KX * b; // half-widths

  // Real-world measurements (cm) of an average adult, front view.
  const P = m
    ? { head: 23, headW: 15.5, neckB: 27, sh: 29, armpit: 43, waist: 70, hip: 88, crotch: 95, knee: 129, ankle: 170, sole: 178,
        wSh: 23, wChest: 17.5, wWaist: 15, wHip: 17.5, wNeck: 6.5, upper: 33, fore: 27, upperW: 11, foreW: 8.5, thigh: 16, calf: 11 }
    : { head: 22, headW: 14.5, neckB: 26, sh: 28, armpit: 40, waist: 63, hip: 82, crotch: 88, knee: 120, ankle: 160, sole: 168,
        wSh: 19.5, wChest: 17, wWaist: 13, wHip: 19, wNeck: 5.8, upper: 30, fore: 24, upperW: 9.5, foreW: 7.5, thigh: 16.5, calf: 10.5 };

  const head = { cx, cy: Y(P.head / 2), rx: (P.headW / 2) * KX, ry: (P.head / 2) * KY, top };
  const neck = { half: P.wNeck * KX * Math.min(b, 1.05), top: Y(P.head - 3), bottom: Y(P.neckB) };
  const shoulderY = Y(P.sh);
  const half = { shoulder: X(P.wSh), chest: X(P.wChest), waist: X(P.wWaist), hip: X(P.wHip) };
  const y = { armpit: Y(P.armpit), waist: Y(P.waist), hip: Y(P.hip), crotch: Y(P.crotch), knee: Y(P.knee), ankle: Y(P.ankle), sole: Y(P.sole) };

  // Arms hang slightly away from the body (12°), matching the pose of AI studio photos.
  const angle = 12;
  const sin = Math.sin((angle * Math.PI) / 180), cos = Math.cos((angle * Math.PI) / 180);
  const sj = half.shoulder - P.upperW * KX * b * 0.45;
  const armPts = (dir: -1 | 1): Pt[] => {
    const s0 = { x: cx + dir * sj, y: shoulderY + 12 };
    const e = { x: s0.x + dir * sin * P.upper * KY, y: s0.y + cos * P.upper * KY };
    const w = { x: e.x + dir * sin * P.fore * KY, y: e.y + cos * P.fore * KY };
    return [s0, e, w];
  };
  const L = armPts(-1), R = armPts(1);
  const handOf = (w: Pt, dir: -1 | 1): Pt => ({ x: w.x + dir * sin * 38, y: w.y + cos * 38 });

  const hipX = half.hip * 0.5;
  const legPts = (dir: -1 | 1): Pt[] => [
    { x: cx + dir * hipX, y: y.hip + 10 },
    { x: cx + dir * (hipX - 2), y: y.knee },
    { x: cx + dir * (hipX - 2), y: y.ankle },
  ];

  return {
    cx, head, neck, shoulderY, half, y,
    arm: { L, R, upper: P.upperW * KX * b, fore: P.foreW * KX * b, angle },
    hand: { L: handOf(L[2], -1), R: handOf(R[2], 1), rx: m ? 19 : 16, ry: m ? 40 : 35 },
    leg: { L: legPts(-1), R: legPts(1), thigh: P.thigh * KX * b, calf: P.calf * KX * b },
    foot: { L: { x: cx - hipX - 10, y: y.sole - 14 }, R: { x: cx + hipX + 10, y: y.sole - 14 }, rx: m ? 30 : 26, ry: 15 },
    ears: { L: { x: cx - head.rx + 1, y: head.cy + 6 }, R: { x: cx + head.rx - 1, y: head.cy + 6 } },
  };
}

/** Smooth torso outline (neck base → shoulders → waist → hips → crotch). */
export function torsoPath(bd: Body): string {
  const { cx, half: h, y, shoulderY: sy, neck } = bd;
  const side = (d: -1 | 1) => ({
    sh: [cx + d * h.shoulder, sy + 8],
    ch: [cx + d * h.chest, y.armpit],
    wa: [cx + d * h.waist, y.waist],
    hi: [cx + d * h.hip, y.hip],
    cr: [cx + d * (h.hip - 10), y.crotch],
  });
  const L = side(-1), R = side(1);
  const p = (a: number[]) => `${a[0].toFixed(1)},${a[1].toFixed(1)}`;
  return [
    `M${p([cx - neck.half, neck.bottom - 4])}`,
    `C${p([cx - neck.half - 14, sy])} ${p([L.sh[0] + 22, sy - 2])} ${p(L.sh)}`,
    `C${p([L.sh[0] - 8, L.sh[1] + 20])} ${p([L.ch[0] - 2, L.ch[1] - 30])} ${p(L.ch)}`,
    `C${p([L.ch[0] + 4, L.ch[1] + 80])} ${p([L.wa[0] - 2, L.wa[1] - 60])} ${p(L.wa)}`,
    `C${p([L.wa[0] - 4, L.wa[1] + 30])} ${p([L.hi[0], L.hi[1] - 30])} ${p(L.hi)}`,
    `L${p(L.cr)} L${p(R.cr)} L${p(R.hi)}`,
    `C${p([R.hi[0], R.hi[1] - 30])} ${p([R.wa[0] + 4, R.wa[1] + 30])} ${p(R.wa)}`,
    `C${p([R.wa[0] + 2, R.wa[1] - 60])} ${p([R.ch[0] - 4, R.ch[1] + 80])} ${p(R.ch)}`,
    `C${p([R.ch[0] + 2, R.ch[1] - 30])} ${p([R.sh[0] + 8, R.sh[1] + 20])} ${p(R.sh)}`,
    `C${p([R.sh[0] - 22, sy - 2])} ${p([cx + neck.half + 14, sy])} ${p([cx + neck.half, neck.bottom - 4])}`,
    "Z",
  ].join(" ");
}

export const poly = (pts: Pt[]) => pts.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ");
