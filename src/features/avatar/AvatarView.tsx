"use client";

import { useEffect, useId, useMemo, useState } from "react";
import type { Item } from "@/lib/types";
import { defaultSettings, type AvatarSettings, type OutfitAvatarOptions } from "./config";
import { BodyShape, HairBack, HairFront } from "./Figure";
import { bodyFor, type Body } from "./geometry";
import { measure, type Measure } from "./measure";
import { dressUp, type Draw } from "./rules";

type Props = {
  items: Item[]; // in the order they were added to the outfit
  urls: Record<string, string>;
  pathOf: (item: Item) => string;
  settings: AvatarSettings | null | undefined;
  options?: OutfitAvatarOptions;
  onOptions?: (o: OutfitAvatarOptions) => void; // editable when given
  compact?: boolean; // smaller, no notes (outfit cards)
  className?: string;
};

const VB = { x: -135, w: 670, h: 1000 }; // room on both sides for close-up bubbles

export function AvatarView({ items, urls, pathOf, settings, options = {}, onOptions, compact, className = "" }: Props) {
  const raw = useId();
  const id = "av" + raw.replace(/[^a-zA-Z0-9]/g, "");
  const s = settings ?? defaultSettings("female");
  const bd = useMemo(() => bodyFor(s), [s]);
  const [measures, setMeasures] = useState<Map<string, Measure>>(new Map());

  const key = items.map((i) => i.id + (urls[pathOf(i)] ? "1" : "0")).join(",");
  useEffect(() => {
    let alive = true;
    (async () => {
      const next = new Map<string, Measure>();
      await Promise.all(items.map(async (it) => {
        const url = urls[pathOf(it)];
        if (!url) return;
        const mm = await measure(pathOf(it), url);
        if (mm) next.set(it.id, mm);
      }));
      if (alive) setMeasures(next);
    })();
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const dressed = useMemo(() => dressUp(items, measures, bd, options), [items, measures, bd, options]);

  const layers: { z: number; node: React.ReactNode }[] = [];
  if (!dressed.hideHair) layers.push({ z: 0, node: <HairBack key="hb" s={s} bd={bd} /> });
  layers.push({ z: 10, node: <BodyShape key="body" s={s} bd={bd} id={id} /> });
  if (!dressed.hideHair) layers.push({ z: 60, node: <HairFront key="hf" s={s} bd={bd} /> });
  dressed.draws.forEach((d, i) => {
    const url = urls[pathOf(d.item)];
    if (!url) return;
    layers.push({ z: d.z, node: <Piece key={`${d.item.id}-${i}`} d={d} url={url} bd={bd} id={`${id}-${i}`} m={measures.get(d.item.id)!} /> });
  });
  layers.sort((a, b) => a.z - b.z);

  const bubbles = layoutBubbles(dressed.bubbles.map((b) => b.anchor), bd);

  return (
    <div className={className}>
      <svg viewBox={`${VB.x} 0 ${VB.w} ${VB.h}`} className="block h-auto w-full" role="img" aria-label="Outfit on avatar">
        <defs>
          <filter id={`${id}-sh`} x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#1b2130" floodOpacity="0.18" />
          </filter>
        </defs>
        {layers.map((l) => l.node)}

        {dressed.bubbles.map((b, i) => {
          const pos = bubbles[i];
          const url = urls[pathOf(b.item)];
          const mm = measures.get(b.item.id);
          if (!url || !mm) return null;
          const r = 50;
          const bw = mm.box.x1 - mm.box.x0, bh = mm.box.y1 - mm.box.y0;
          const sc = (r * 1.45) / Math.max(bw, bh);
          return (
            <g key={`bub-${b.item.id}`}>
              {b.anchor && (
                <>
                  <line x1={b.anchor.x} y1={b.anchor.y} x2={pos.x + (pos.x < bd.cx ? r : -r)} y2={pos.y} stroke="#9aa1b2" strokeWidth="1.5" strokeDasharray="3 4" />
                  <circle cx={b.anchor.x} cy={b.anchor.y} r="3.5" fill="#9aa1b2" />
                </>
              )}
              <clipPath id={`${id}-b${i}`}><circle cx={pos.x} cy={pos.y} r={r} /></clipPath>
              <circle cx={pos.x} cy={pos.y} r={r} fill="#ffffff" stroke="#d6d9e0" strokeWidth="1.5" />
              <image href={url} clipPath={`url(#${id}-b${i})`} preserveAspectRatio="none"
                x={pos.x - ((mm.box.x0 + mm.box.x1) / 2) * sc} y={pos.y - ((mm.box.y0 + mm.box.y1) / 2) * sc} width={mm.w * sc} height={mm.h * sc} />
            </g>
          );
        })}
      </svg>

      {!compact && (onOptions || dressed.notes.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {onOptions && dressed.hasTopAndBottom && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(options.tucked)} onChange={(e) => onOptions({ ...options, tucked: e.target.checked })} />
              Tuck the top in
            </label>
          )}
          {dressed.notes.map((n) => <span key={n} className="text-mute">{n}</span>)}
        </div>
      )}
    </div>
  );
}

/** Stack bubbles down the left/right margins near the spot they point to, without overlapping. */
function layoutBubbles(anchors: ({ x: number; y: number } | null)[], bd: Body) {
  const out: { x: number; y: number }[] = new Array(anchors.length);
  const sides = { L: [] as number[], R: [] as number[] };
  anchors.forEach((a, i) => (a && a.x < bd.cx ? sides.L : sides.R).push(i));
  for (const [side, idx] of Object.entries(sides)) {
    const x = side === "L" ? VB.x + 62 : VB.x + VB.w - 62;
    const order = idx.slice().sort((a, b) => (anchors[a]?.y ?? 2000) - (anchors[b]?.y ?? 2000));
    let yNext = 70;
    for (const i of order) {
      const want = anchors[i]?.y ?? yNext;
      const y = Math.max(yNext, Math.min(want, VB.h - 60));
      out[i] = { x, y };
      yNext = y + 112;
    }
  }
  return out;
}

/** One clothing picture on the mannequin (or a fabric-filled hijab/scarf shape). */
function Piece({ d, url, bd, id, m }: { d: Draw; url: string; bd: Body; id: string; m: Measure }) {
  if (d.fabric) return <Fabric kind={d.fabric} url={url} bd={bd} id={id} m={m} color={d.item.color_hex ?? "#bbbbbb"} />;
  const img = (
    <image href={url} x={d.rect.x} y={d.rect.y} width={d.rect.w} height={d.rect.h} preserveAspectRatio="none"
      transform={d.rotate ? `rotate(${d.rotate.deg} ${d.rotate.cx} ${d.rotate.cy})` : undefined} />
  );
  return (
    <g filter={`url(#${id.split("-")[0]}-sh)`}>
      {(d.clipRect || d.clipCircle) && (
        <clipPath id={`${id}-c`}>
          {d.clipRect && <rect x={d.clipRect.x} y={d.clipRect.y} width={d.clipRect.w} height={d.clipRect.h} />}
          {d.clipCircle && <circle cx={d.clipCircle.cx} cy={d.clipCircle.cy} r={d.clipCircle.r} />}
        </clipPath>
      )}
      <g clipPath={d.clipRect || d.clipCircle ? `url(#${id}-c)` : undefined}>{img}</g>
    </g>
  );
}

/**
 * A hijab or neck scarf: a folded product photo can't be "worn", so we draw the worn shape
 * and fill it with the item's own fabric (its colour and pattern), plus soft shading.
 */
function Fabric({ kind, url, bd, id, m, color }: { kind: "hijab" | "scarf"; url: string; bd: Body; id: string; m: Measure; color: string }) {
  const { cx, head, neck, shoulderY, half } = bd;
  const { cy, rx, ry, top } = head;
  const d = kind === "hijab"
    ? `M${cx - rx - 15},${cy}
       C${cx - rx - 17},${top - 24} ${cx + rx + 17},${top - 24} ${cx + rx + 15},${cy}
       C${cx + rx + 17},${cy + ry * 0.95} ${cx + half.shoulder * 0.85},${neck.bottom - 6} ${cx + half.shoulder * 0.98},${shoulderY + 46}
       Q${cx},${shoulderY + 92} ${cx - half.shoulder * 0.98},${shoulderY + 46}
       C${cx - half.shoulder * 0.85},${neck.bottom - 6} ${cx - rx - 17},${cy + ry * 0.95} ${cx - rx - 15},${cy} Z
       M${cx},${cy - ry * 0.72} a${rx * 0.74},${ry * 0.8} 0 1,0 0.01,0 Z`
    : `M${cx - neck.half - 16},${neck.top + 18} Q${cx},${neck.top + 34} ${cx + neck.half + 16},${neck.top + 18}
       L${cx + neck.half + 22},${neck.bottom + 12} Q${cx},${neck.bottom + 34} ${cx - neck.half - 22},${neck.bottom + 12} Z
       M${cx - 30},${neck.bottom + 4} l26,-6 l8,150 l-30,6 Z
       M${cx + 2},${neck.bottom + 6} l24,-4 l10,118 l-28,6 Z`;
  // Fill with the middle of the fabric picture (away from folded edges), enlarged.
  const bw = m.box.x1 - m.box.x0, bh = m.box.y1 - m.box.y0;
  const zoom = 300 / (Math.min(bw, bh) * 0.6);
  const w = m.w * zoom, h = m.h * zoom;
  const fx = ((m.box.x0 + m.box.x1) / 2) * zoom, fy = ((m.box.y0 + m.box.y1) / 2) * zoom;
  const ox = cx - fx, oy = (kind === "hijab" ? shoulderY : neck.bottom + 40) - fy;
  return (
    <g>
      <defs>
        <pattern id={`${id}-p`} patternUnits="userSpaceOnUse" x={ox} y={oy} width={w} height={h}>
          <image href={url} x="0" y="0" width={w} height={h} preserveAspectRatio="none" />
        </pattern>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity="0.22" />
          <stop offset="0.35" stopColor="#000" stopOpacity="0" />
          <stop offset="0.65" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </linearGradient>
      </defs>
      <path d={d} fill={color} fillRule="evenodd" />
      <path d={d} fill={`url(#${id}-p)`} fillRule="evenodd" />
      <path d={d} fill={`url(#${id}-s)`} fillRule="evenodd" stroke="rgba(27,33,48,0.18)" strokeWidth="1.2" />
    </g>
  );
}
