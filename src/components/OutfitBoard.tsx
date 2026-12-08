"use client";

import { useRef } from "react";
import type { Item, LayoutEntry } from "@/lib/types";

export const SLOTS: Record<string, Omit<LayoutEntry, "item_id" | "z">> = {
  accessory: { x: 80, y: 13, w: 22 },
  outerwear: { x: 33, y: 31, w: 46 },
  top: { x: 52, y: 27, w: 44 },
  dress: { x: 50, y: 42, w: 54 },
  bottom: { x: 50, y: 63, w: 40 },
  shoes: { x: 50, y: 89, w: 30 },
  bag: { x: 81, y: 57, w: 28 },
  jewelry: { x: 19, y: 50, w: 16 },
  other: { x: 50, y: 50, w: 32 },
};

export function slotFor(category: string, existing: LayoutEntry[], item_id: string): LayoutEntry {
  const base = SLOTS[category] ?? SLOTS.other;
  const sameSpot = existing.filter((e) => Math.abs(e.x - base.x) < 4 && Math.abs(e.y - base.y) < 4).length;
  const z = existing.reduce((m, e) => Math.max(m, e.z), 0) + 1;
  return { item_id, x: base.x + sameSpot * 6, y: base.y + sameSpot * 4, w: base.w, z };
}

type Props = {
  layout: LayoutEntry[];
  items: Record<string, Item>;
  urls: Record<string, string>;
  pathOf: (item: Item) => string;
  editable?: boolean;
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  onChange?: (layout: LayoutEntry[]) => void;
  className?: string;
};

export function OutfitBoard({ layout, items, urls, pathOf, editable, selected, onSelect, onChange, className = "" }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number } | null>(null);

  const onDown = (e: React.PointerEvent, entry: LayoutEntry) => {
    if (!editable) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: entry.item_id, sx: e.clientX, sy: e.clientY, ox: entry.x, oy: entry.y };
    onSelect?.(entry.item_id);
    const top = layout.reduce((m, l) => Math.max(m, l.z), 0);
    if (entry.z < top) onChange?.(layout.map((l) => (l.item_id === entry.item_id ? { ...l, z: top + 1 } : l)));
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, d.ox + ((e.clientX - d.sx) / r.width) * 100));
    const y = Math.min(100, Math.max(0, d.oy + ((e.clientY - d.sy) / r.height) * 100));
    onChange?.(layout.map((l) => (l.item_id === d.id ? { ...l, x, y } : l)));
  };
  const onUp = () => { drag.current = null; };

  return (
    <div
      ref={ref}
      className={`stage relative aspect-[3/4] w-full touch-none select-none overflow-hidden rounded-2xl ${className}`}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onClick={(e) => { if (e.target === ref.current) onSelect?.(null); }}
    >
      {layout.map((l) => {
        const item = items[l.item_id];
        const url = item ? urls[pathOf(item)] : undefined;
        return (
          <div
            key={l.item_id}
            className={`absolute ${editable ? "cursor-grab active:cursor-grabbing" : ""}`}
            style={{ left: `${l.x}%`, top: `${l.y}%`, width: `${l.w}%`, zIndex: l.z, transform: "translate(-50%, -50%)" }}
          >
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={url}
                alt={item?.name ?? ""}
                draggable={false}
                onPointerDown={(e) => onDown(e, l)}
                className={`garment block w-full ${editable && selected === l.item_id ? "rounded-lg outline-2 outline-dashed outline-cobalt" : ""}`}
              />
            ) : (
              <div className="aspect-square w-full rounded-lg bg-chalk/70" />
            )}
          </div>
        );
      })}
    </div>
  );
}
