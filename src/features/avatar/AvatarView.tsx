"use client";

import { useEffect, useId, useMemo, useState } from "react";
import type { Item } from "@/lib/types";
import { CX, WIDTH, type OutfitAvatarOptions } from "./config";
import { measure, type Measure } from "./measure";
import { buildLook, type Draw } from "./rules";
import { useWearerShape } from "./shape";
import { useHemFits, useHijabFits } from "./landmarks";

type Props = {
  items: Item[]; // in the order they were added to the outfit
  urls: Record<string, string>;
  pathOf: (item: Item) => string;
  options?: OutfitAvatarOptions;
  onOptions?: (o: OutfitAvatarOptions) => void; // editable when given
  compact?: boolean; // outfit cards: no notes or controls
  wearer?: string | null; // whose body proportions to use (their measurements, if they've added them)
  className?: string;
};

/** The outfit on an invisible mannequin, with accessories as tiles beside it. */
export function AvatarView({ items, urls, pathOf, options = {}, onOptions, compact, wearer, className = "" }: Props) {
  const shape = useWearerShape(wearer);
  const raw = useId();
  const id = "lk" + raw.replace(/[^a-zA-Z0-9]/g, "");
  // What's on show: the pieces and their measurements, together. While new pieces are being
  // measured, the current outfit stays as it is, then the new one replaces it in one go
  // (instead of pieces dropping out and coming back while you pick).
  const [ready, setReady] = useState<{ items: Item[]; measures: Map<string, Measure>; key: string }>({ items: [], measures: new Map(), key: "" });
  const measures = ready.measures, measuredKey = ready.key;

  // the links themselves are part of the key: when a fresh link arrives for a photo that
  // couldn't be downloaded, it's measured again (ones that worked come from the cache)
  const key = items.map((i) => `${i.id}=${urls[pathOf(i)] ?? ""}`).join(",");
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
      if (alive) setReady({ items, measures: next, key });
    })();
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const fits = useHijabFits(items, urls, pathOf); // a hijab's shoulders and chin, found by AI once
  const hems = useHemFits(items, urls, pathOf); // a top's front hem, if its back hangs lower (found by AI once)
  const look = useMemo(() => buildLook(ready.items, measures, options, shape, fits, hems), [ready.items, measures, options, shape, fits, hems]);

  // Nothing could be placed on the mannequin (an unusual picture, or photos that couldn't be
  // downloaded yet): show the pieces as they are instead of an empty frame.
  if (measuredKey === key && !look.draws.length && !look.tiles.some((t) => measures.has(t.item.id))) {
    const shown = ready.items.filter((i) => urls[pathOf(i)]);
    if (shown.length) return (
      <div className={`flex flex-wrap items-center justify-center gap-3 ${className}`}>
        {shown.map((i) => <img key={i.id} src={urls[pathOf(i)]} alt={i.name} className="garment max-h-64 max-w-[45%] object-contain" />)}
      </div>
    );
  }

  // Frame: the outfit's own height, with tiles stacked beside it.
  const pad = 30;
  const y0 = look.bounds.y0 - pad;
  const outfitH = look.bounds.y1 - look.bounds.y0 + pad * 2;
  const tile = 120, gap = 16;
  const perCol = Math.max(1, Math.floor((outfitH + gap) / (tile + gap)));
  const cols = look.tiles.length ? Math.ceil(look.tiles.length / perCol) : 0;
  const tilesH = Math.min(look.tiles.length, perCol) * (tile + gap) - gap;
  const h = Math.max(outfitH, tilesH + pad * 2);
  // tiles go on the right; a second column (if needed) on the left
  const tilePos = (i: number) => {
    const col = Math.floor(i / perCol), row = i % perCol;
    const x = col % 2 === 0 ? WIDTH - tile - 8 - Math.floor(col / 2) * (tile + gap) : 8 + Math.floor(col / 2) * (tile + gap);
    return { x, y: y0 + pad + row * (tile + gap) };
  };
  const vbX = cols > 2 ? -((Math.ceil(cols / 2) - 1) * (tile + gap)) : 0;
  const vbW = WIDTH - vbX * 2;

  return (
    <div className={className}>
      <svg viewBox={`${vbX} ${y0} ${vbW} ${h}`} className="block h-auto w-full" role="img" aria-label="Outfit">
        <defs>
          <filter id={`${id}-sh`} x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#1b2130" floodOpacity="0.16" />
          </filter>
        </defs>

        {look.draws.slice().sort((a, b) => a.z - b.z).map((d, i) => {
          const url = urls[pathOf(d.item)];
          return url ? <Piece key={`${d.item.id}-${i}`} d={d} url={url} id={`${id}-${i}`} shadow={`${id}-sh`} /> : null;
        })}

        {look.tiles.map((t, i) => {
          const url = urls[pathOf(t.item)];
          const mm = measures.get(t.item.id);
          if (!url || !mm) return null;
          const p = tilePos(i);
          const bw = mm.box.x1 - mm.box.x0, bh = mm.box.y1 - mm.box.y0;
          const sc = (tile * 0.8) / Math.max(bw, bh);
          return (
            <g key={`tile-${t.item.id}-${i}`}>
              <rect x={p.x} y={p.y} width={tile} height={tile} rx="18" fill="#ffffff" stroke="#e3e5ea" strokeWidth="1.5" />
              <image href={url} preserveAspectRatio="none" filter={`url(#${id}-sh)`}
                x={p.x + tile / 2 - ((mm.box.x0 + mm.box.x1) / 2) * sc} y={p.y + tile / 2 - ((mm.box.y0 + mm.box.y1) / 2) * sc}
                width={mm.w * sc} height={mm.h * sc} />
            </g>
          );
        })}
      </svg>

      {!compact && (onOptions || look.notes.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          {onOptions && look.hasTopAndBottom && look.canTuck && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(options.tucked)} onChange={(e) => onOptions({ ...options, tucked: e.target.checked })} />
              Tuck the top in
            </label>
          )}
          {look.notes.map((n) => <span key={n} className="text-mute">{n}</span>)}
        </div>
      )}
    </div>
  );
}

function Piece({ d, url, id, shadow }: { d: Draw; url: string; id: string; shadow: string }) {
  const { x, y, w, h } = d.rect;
  const flip = d.flip ? `translate(${2 * (x + w / 2)} 0) scale(-1 1)` : undefined;
  return (
    <g filter={`url(#${shadow})`}>
      {(d.clipRect || d.clipPath) && (
        <clipPath id={`${id}-c`}>
          {d.clipPath ? <path d={d.clipPath} clipRule="evenodd" /> : <rect x={d.clipRect!.x} y={d.clipRect!.y} width={d.clipRect!.w} height={d.clipRect!.h} />}
        </clipPath>
      )}
      <g clipPath={d.clipRect || d.clipPath ? `url(#${id}-c)` : undefined}>
        <image href={url} x={x} y={y} width={w} height={h} preserveAspectRatio="none" transform={flip} />
      </g>
    </g>
  );
}

void CX;
