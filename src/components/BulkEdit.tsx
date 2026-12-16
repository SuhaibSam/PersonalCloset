"use client";

import { useState } from "react";
import { Sheet } from "@/components/Picker";
import { ErrorNote } from "@/components/ui";
import { BIN_DAYS, putInBin } from "@/lib/bin";
import { CATEGORIES, SEASONS } from "@/lib/constants";
import { supabase } from "@/lib/supabase";
import type { Item } from "@/lib/types";

// Closet → Select → Edit: change many pieces at once (category, seasons, privacy, favourite,
// storage), or delete them (to Recently deleted).

type Patch = Partial<Pick<Item, "category" | "seasons" | "is_private" | "favorite" | "stored_at">>;

export function BulkEdit({ items, uid, onClose, onChanged, onDeleted }: {
  items: Item[]; uid: string; onClose: () => void;
  onChanged: (ids: string[], patch: Patch) => void; onDeleted: (ids: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [seasons, setSeasons] = useState<string[]>([]);
  const [sure, setSure] = useState(false);
  const ids = items.map((i) => i.id);
  const n = items.length, them = n === 1 ? "it" : `all ${n}`;

  const apply = async (patch: Patch, message: string) => {
    setBusy(true); setError(null); setDone(null);
    const { error } = await supabase().from("items").update(patch).in("id", ids).eq("owner_id", uid);
    setBusy(false);
    if (error) return setError(error.message);
    onChanged(ids, patch);
    setDone(message);
  };
  const remove = async () => {
    setBusy(true); setError(null);
    const { error } = await putInBin("item", ids);
    setBusy(false);
    if (error) return setError(error);
    onDeleted(ids);
    onClose();
  };
  const label = (s: string) => s[0].toUpperCase() + s.slice(1);

  return (
    <Sheet title={`Edit ${n} piece${n === 1 ? "" : "s"}`} labelledBy="bulk-edit" onClose={onClose}
      footer={
        <div className="w-full space-y-2">
          {/* in the footer, so it's seen however far down the sheet you are */}
          {done && <p className="rounded-xl bg-ok-soft px-3 py-2 text-sm text-ink" role="status">{done}</p>}
          <ErrorNote>{error}</ErrorNote>
          <button className="btn btn-ghost w-full justify-center" onClick={onClose}>Done</button>
        </div>
      }>
      <div className="space-y-5 px-4 pb-2">

        <section>
          <h3 className="text-sm font-semibold">Category</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <button key={c.id} className="chip" disabled={busy} aria-pressed={items.every((i) => i.category === c.id)}
                onClick={() => apply({ category: c.id }, `Moved ${them} to ${c.label}.`)}>{c.label}</button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="text-sm font-semibold">Seasons</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {SEASONS.map((s) => (
              <button key={s} className="chip" aria-pressed={seasons.includes(s)}
                onClick={() => setSeasons((l) => (l.includes(s) ? l.filter((x) => x !== s) : [...l, s]))}>{label(s)}</button>
            ))}
          </div>
          <button className="btn btn-ghost btn-sm mt-2" disabled={busy || !seasons.length}
            onClick={() => apply({ seasons: SEASONS.filter((s) => seasons.includes(s)) }, `Set ${them} to ${seasons.length === 4 ? "all year" : SEASONS.filter((s) => seasons.includes(s)).map(label).join(", ")}.`)}>
            Set seasons
          </button>
        </section>

        <section className="grid gap-5 sm:grid-cols-3">
          <div>
            <h3 className="text-sm font-semibold">Who can see</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => apply({ is_private: true }, `${n === 1 ? "It's" : "They're"} hidden from friends now.`)}>Only me</button>
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => apply({ is_private: false }, `Friends can see ${n === 1 ? "it" : "them"} now.`)}>Friends too</button>
            </div>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Favourites</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => apply({ favorite: true }, "Added to favourites.")}>Add</button>
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => apply({ favorite: false }, "Removed from favourites.")}>Remove</button>
            </div>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Storage</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => apply({ stored_at: new Date().toLocaleDateString("en-CA") }, `Put ${them} in storage. Outfit ideas skip ${n === 1 ? "it" : "them"}.`)}>Put away</button>
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => apply({ stored_at: null }, `Brought ${them} out of storage.`)}>Bring out</button>
            </div>
          </div>
        </section>

        <section className="border-t border-line/70 pt-4">
          <button className={`btn w-full justify-center ${sure ? "btn-danger" : "btn-ghost"}`} disabled={busy} onBlur={() => setSure(false)}
            onClick={() => (sure ? remove() : setSure(true))}>
            {sure ? `Tap again: delete ${n} piece${n === 1 ? "" : "s"}` : `Delete ${n} piece${n === 1 ? "" : "s"}`}
          </button>
          <p className="mt-1.5 text-center text-xs text-mute">They go to Recently deleted for {BIN_DAYS} days.</p>
        </section>
      </div>
    </Sheet>
  );
}
