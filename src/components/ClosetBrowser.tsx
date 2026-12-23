"use client";

import { Picker } from "./Picker";
import { useEffect, useMemo, useRef, useState } from "react";
import { CATEGORIES, SEASONS } from "@/lib/constants";
import { displayPath, type Item } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { GarmentCard } from "./GarmentCard";
import { parseSearch, searchItems } from "@/lib/search";
import { wardrobeOf } from "@/lib/gaps";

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
  /** Your own closet: show "In the wash" and let pieces be marked clean. */
  onClean?: (ids: string[]) => Promise<void>;
};

const SORTS = {
  newest: { label: "Newest", fn: (a: Item, b: Item) => b.created_at.localeCompare(a.created_at) },
  least: { label: "Least worn", fn: (a: Item, b: Item) => a.wear_count - b.wear_count },
  most: { label: "Most worn", fn: (a: Item, b: Item) => b.wear_count - a.wear_count },
  color: { label: "Colour", fn: (a: Item, b: Item) => (a.color ?? "").localeCompare(b.color ?? "") },
};

export function ClosetBrowser({ items, linkToItem = true, onPick, selectedIds, dense, selectable, onShown, onClean }: Props) {
  const [cat, setCat] = useState<string>("all");
  const menswear = useMemo(() => wardrobeOf(items, "") === "men", [items]);
  const [season, setSeason] = useState<string>("all");
  const [q, setQ] = useState("");
  const [favs, setFavs] = useState(false);
  const [sort, setSort] = useState<keyof typeof SORTS>("newest");
  const [brand, setBrand] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const washing = useMemo(() => items.filter((i) => i.in_wash_since), [items]);
  const storedCount = useMemo(() => items.filter((i) => i.stored_at).length, [items]);
  const fixingCount = useMemo(() => items.filter((i) => i.repair_since).length, [items]);
  useEffect(() => { if (cat === "fixing" && !fixingCount) setCat("all"); }, [cat, fixingCount]);
  useEffect(() => { if (cat === "wash" && !washing.length) setCat("all"); }, [cat, washing.length]);
  useEffect(() => { if (cat === "stored" && !storedCount) setCat("all"); }, [cat, storedCount]);
  // The closet's search and filters live in the address (?q=…&cat=…), so Back from a piece, a reload
  // or a shared link keeps them. Only the page's own closet (not the outfit editor's small picker),
  // and the address is replaced, not added to: the back button still leaves the closet in one step.
  const synced = useRef(false);
  useEffect(() => {
    if (dense || typeof location === "undefined") return;
    const p = new URLSearchParams(location.search);
    const show = p.get("show"); // /closet?show=stored (from Today's season card)
    const c = p.get("cat") ?? (show === "stored" ? "stored" : null);
    if (c && /^[a-z]{2,12}$/.test(c)) setCat(c);
    const s2 = p.get("season"); if (s2 && /^[a-z]{2,12}$/.test(s2)) setSeason(s2);
    const qq = p.get("q"); if (qq) setQ(qq.slice(0, 120));
    if (p.get("fav") === "1") setFavs(true);
    const so = p.get("sort"); if (so && so in SORTS) setSort(so as keyof typeof SORTS);
    const b = p.get("brand"); if (b) setBrand(b.slice(0, 60));
    synced.current = true;
  }, [dense]);
  useEffect(() => {
    if (dense || !synced.current) return;
    const t = setTimeout(() => { // typing waits a moment, so the address isn't rewritten on every letter
      const p = new URLSearchParams(location.search);
      const set = (k: string, v: string | null) => (v ? p.set(k, v) : p.delete(k));
      set("q", q.trim() || null);
      set("cat", cat !== "all" ? cat : null);
      set("season", season !== "all" ? season : null);
      set("fav", favs ? "1" : null);
      set("sort", sort !== "newest" ? sort : null);
      set("brand", brand !== "all" ? brand : null);
      p.delete("show");
      const next = `${location.pathname}${p.size ? `?${p}` : ""}${location.hash}`;
      if (next !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(history.state, "", next);
    }, 350);
    return () => clearTimeout(t);
  }, [dense, q, cat, season, favs, sort, brand]);
  const active = (season !== "all" ? 1 : 0) + (brand !== "all" ? 1 : 0) + (favs ? 1 : 0) + (sort !== "newest" ? 1 : 0);
  const brands = useMemo(() => [...new Set(items.map((i) => i.brand?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b)), [items]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    items.forEach((i) => (m[i.category] = (m[i.category] ?? 0) + 1));
    return m;
  }, [items]);

  const understood = useMemo(() => (q.trim() ? parseSearch(q).labels : []), [q]);
  const shown = useMemo(() => {
    const found = q.trim() ? searchItems(items, q) : items; // plain words: "green dress for a wedding"
    return found
      .filter((i) => cat === "all" || (cat === "wash" ? i.in_wash_since : cat === "stored" ? i.stored_at : cat === "fixing" ? i.repair_since : i.category === cat))
      .filter((i) => season === "all" || i.seasons.includes(season))
      .filter((i) => !favs || i.favorite)
      .filter((i) => brand === "all" || i.brand?.trim() === brand)
      .sort(q.trim() && sort === "newest" ? () => 0 : SORTS[sort].fn); // a search keeps its best-first order
  }, [items, cat, season, q, favs, sort, brand]);

  const urls = useSignedUrls(shown.map(displayPath));
  useEffect(() => { onShown?.(shown); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      {!dense && (
        <div className="mb-3 flex gap-2">
          <input className="field !py-2.5" type="search" name="closetSearch" autoComplete="off" spellCheck={false} enterKeyHint="search" placeholder={menswear ? "Try “navy shirt”…" : "Try “green dress”…"} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clothes" />
          <button className={`btn shrink-0 !py-2 ${filtersOpen || active ? "btn-primary" : "btn-ghost"}`} onClick={() => setFiltersOpen(!filtersOpen)} aria-expanded={filtersOpen}>
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
            Filter{active ? ` ${active}` : ""}
          </button>
        </div>
      )}
      {!dense && understood.length > 0 && (
        <p className="-mt-1 mb-3 flex flex-wrap items-center gap-1.5 text-xs text-mute" aria-live="polite">
          <span>Looking for</span>
          {understood.map((l) => <span key={l} className="rounded-full bg-paper px-2 py-0.5 font-medium text-ink ring-1 ring-line">{l}</span>)}
        </p>
      )}
      {!dense && filtersOpen && (
        <div className="mb-4 space-y-3 rounded-2xl bg-paper p-4">
          <div className="flex flex-wrap gap-2">
            <button className="chip" aria-pressed={favs} onClick={() => setFavs(!favs)}>♥ Favourites</button>
            {SEASONS.map((s) => (
              <button key={s} className="chip" aria-pressed={season === s} onClick={() => setSeason(season === s ? "all" : s)}>{s[0].toUpperCase() + s.slice(1)}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Picker className="!py-2" label="Sort by" value={sort} onChange={(v) => setSort(v as keyof typeof SORTS)}
              options={Object.entries(SORTS).map(([k, v]) => ({ value: k, label: v.label }))} display={(o) => `Sort: ${o?.label ?? ""}`} />
            {brands.length > 0 ? (
              <Picker className="!py-2" label="Brand" value={brand} onChange={setBrand}
                options={[{ value: "all", label: "Any brand" }, ...brands.map((b) => ({ value: b, label: b }))]} />
            ) : <span />}
          </div>
          {active > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={() => { setSeason("all"); setBrand("all"); setFavs(false); setSort("newest"); }}>Clear filters</button>
          )}
        </div>
      )}
      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        <button className="chip" aria-pressed={cat === "all"} onClick={() => setCat("all")}>All {items.length}</button>
        {onClean && washing.length > 0 && (
          <button className="chip" aria-pressed={cat === "wash"} onClick={() => setCat(cat === "wash" ? "all" : "wash")}>In the wash {washing.length}</button>
        )}
        {!dense && storedCount > 0 && (
          <button className="chip" aria-pressed={cat === "stored"} onClick={() => setCat(cat === "stored" ? "all" : "stored")}>In storage {storedCount}</button>
        )}
        {!dense && fixingCount > 0 && (
          <button className="chip" aria-pressed={cat === "fixing"} onClick={() => setCat(cat === "fixing" ? "all" : "fixing")}>Being fixed {fixingCount}</button>
        )}
        {CATEGORIES.filter((c) => counts[c.id]).map((c) => (
          <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
            {c.label} {counts[c.id]}
          </button>
        ))}
      </div>
      {onClean && cat === "wash" && washing.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-info-soft px-4 py-3 text-sm">
          <p className="min-w-0 flex-1">Outfit ideas skip these until they&apos;re clean. Open a piece to mark just that one.</p>
          <button className="btn btn-primary btn-sm" disabled={cleaning}
            onClick={async () => { setCleaning(true); try { await onClean(washing.map((i) => i.id)); } finally { setCleaning(false); } }}>
            {cleaning ? "Saving…" : "All clean"}
          </button>
        </div>
      )}
      {dense && (
        <input className="field mb-3 !py-2" type="search" name="closetSearch" autoComplete="off" spellCheck={false} enterKeyHint="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clothes" />
      )}
      {shown.length === 0 ? (
        <p className="py-10 text-center text-mute [overflow-wrap:anywhere]">{q.trim() ? `Nothing in your closet matches “${q.trim()}”.` : "Nothing matches these filters."}</p>
      ) : (
        // a big closet: the browser skips drawing cards that are off screen (they remember their size)
        <div className={`${dense ? "grid grid-cols-3 gap-3" : "grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"} ${shown.length > 60 ? "lazy-cards" : ""}`}>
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
