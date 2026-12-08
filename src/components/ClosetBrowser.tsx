"use client";

import { useEffect, useMemo, useState } from "react";
import { CATEGORIES, SEASONS } from "@/lib/constants";
import { displayPath, type Item } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { GarmentCard } from "./GarmentCard";

type Props = {
  items: Item[];
  linkToItem?: boolean;
  onPick?: (item: Item) => void;
  selectedIds?: Set<string>;
  dense?: boolean;
  /** Selection mode (shows tick boxes). Use with onPick and selectedIds. */
  selectable?: boolean;
  /** Called with the items currently shown after filters, e.g. for "Select all". */
  onShown?: (items: Item[]) => void;
};

const SORTS = {
  newest: { label: "Newest", fn: (a: Item, b: Item) => b.created_at.localeCompare(a.created_at) },
  least: { label: "Least worn", fn: (a: Item, b: Item) => a.wear_count - b.wear_count },
  most: { label: "Most worn", fn: (a: Item, b: Item) => b.wear_count - a.wear_count },
  color: { label: "Colour", fn: (a: Item, b: Item) => (a.color ?? "").localeCompare(b.color ?? "") },
};

export function ClosetBrowser({ items, linkToItem = true, onPick, selectedIds, dense, selectable, onShown }: Props) {
  const [cat, setCat] = useState<string>("all");
  const [season, setSeason] = useState<string>("all");
  const [q, setQ] = useState("");
  const [favs, setFavs] = useState(false);
  const [sort, setSort] = useState<keyof typeof SORTS>("newest");
  const [brand, setBrand] = useState("all");
  const brands = useMemo(() => [...new Set(items.map((i) => i.brand?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b)), [items]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    items.forEach((i) => (m[i.category] = (m[i.category] ?? 0) + 1));
    return m;
  }, [items]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items
      .filter((i) => cat === "all" || i.category === cat)
      .filter((i) => season === "all" || i.seasons.includes(season))
      .filter((i) => !favs || i.favorite)
      .filter((i) => brand === "all" || i.brand?.trim() === brand)
      .filter((i) => !needle || [i.name, i.color, i.brand, i.material, i.pattern, i.size, ...i.tags, i.notes].join(" ").toLowerCase().includes(needle))
      .sort(SORTS[sort].fn);
  }, [items, cat, season, q, favs, sort, brand]);

  const urls = useSignedUrls(shown.map(displayPath));
  useEffect(() => { onShown?.(shown); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        <button className="chip" aria-pressed={cat === "all"} onClick={() => setCat("all")}>All {items.length}</button>
        {CATEGORIES.filter((c) => counts[c.id]).map((c) => (
          <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
            {c.label} {counts[c.id]}
          </button>
        ))}
      </div>
      {!dense && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <input className="field max-w-xs !py-2" placeholder="Search name, brand, colour, tag" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clothes" />
          <select className="field w-auto !py-2" value={season} onChange={(e) => setSeason(e.target.value)} aria-label="Season">
            <option value="all">Any season</option>
            {SEASONS.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
          {brands.length > 0 && (
            <select className="field w-auto !py-2" value={brand} onChange={(e) => setBrand(e.target.value)} aria-label="Brand">
              <option value="all">Any brand</option>
              {brands.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          )}
          <select className="field w-auto !py-2" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)} aria-label="Sort">
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <button className="chip" aria-pressed={favs} onClick={() => setFavs(!favs)}>♥ Favourites</button>
        </div>
      )}
      {dense && (
        <input className="field mb-3 !py-2" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clothes" />
      )}
      {shown.length === 0 ? (
        <p className="py-10 text-center text-mute">Nothing matches these filters.</p>
      ) : (
        <div className={dense ? "grid grid-cols-3 gap-3" : "grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"}>
          {shown.map((item) => (
            <GarmentCard
              key={item.id}
              item={item}
              url={urls[displayPath(item)]}
              href={linkToItem && !onPick ? `/item/${item.id}` : undefined}
              onClick={onPick ? () => onPick(item) : undefined}
              selected={selectedIds?.has(item.id)}
              compact={dense}
              selectable={selectable}
            />
          ))}
        </div>
      )}
    </div>
  );
}
