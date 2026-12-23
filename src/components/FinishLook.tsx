"use client";

import { useMemo } from "react";
import { Sheet } from "@/components/Picker";
import { finishTheLook } from "@/lib/finishLook";
import { wardrobeOf } from "@/lib/gaps";
import { displayPath, type Item } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { swatch } from "@/lib/colourNames";

// The outfit editor's "Finish the look" sheet: a few finishing touches per missing slot, one tap to add.

export function FinishLook({ outfit, pool, onAdd, onClose }: { outfit: Item[]; pool: Item[]; onAdd: (item: Item) => void; onClose: () => void }) {
  const groups = useMemo(() => finishTheLook(outfit, pool), [outfit, pool]);
  const urls = useSignedUrls(groups.flatMap((g) => g.picks.map((p) => displayPath(p.item))));

  return (
    <Sheet title="Finish the look" labelledBy="finish-look" onClose={onClose}
      footer={<button className="btn btn-ghost w-full justify-center" onClick={onClose}>Done</button>}>
      <div className="space-y-5 px-4 pb-2">
        {groups.length === 0 ? (
          <p className="py-6 text-center text-sm text-mute">
            {outfit.length ? "Nothing in your closet adds to this one right now. Pieces in the wash or in storage are left out." : "Add a few clothes first, then come back for the finishing touches."}
          </p>
        ) : groups.map((g) => (
          <section key={g.slot}>
            <h3 className="text-sm font-semibold">{g.slot === "accessory" && wardrobeOf(pool, "") === "men" ? "Accessories" : g.label}</h3>
            <ul className="mt-2 space-y-2">
              {g.picks.map(({ item, why }) => {
                const dot = swatch(item);
                const url = urls[displayPath(item)];
                return (
                  <li key={item.id} className="flex items-center gap-3 rounded-xl bg-chalk/60 p-2 pr-3">
                    <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-paper">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {url ? <img loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} src={url} alt="" className="h-full w-full object-contain" /> : <span className="text-xs text-mute">…</span>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]">{item.name}</p>
                      {why && (
                        <p className="flex items-center gap-1.5 text-xs text-mute">
                          {dot && <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-2 dark:ring-white/45" style={{ background: dot }} aria-hidden="true" />}
                          <span className="min-w-0">{why[0].toUpperCase() + why.slice(1)}</span>
                        </p>
                      )}
                    </div>
                    <button className="btn btn-primary btn-sm shrink-0" onClick={() => onAdd(item)}>Add</button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
