"use client";

import { useEffect, useMemo, useState } from "react";
import { slotFor } from "@/components/OutfitBoard";
import { Sheet } from "@/components/Picker";
import { ErrorNote, Spinner } from "@/components/ui";
import { styleIt } from "@/lib/styleIt";
import { supabase } from "@/lib/supabase";
import { displayPath, type Item, type LayoutEntry } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";

// Item page → "Style it 5 ways": five outfits around this piece, from relaxed to dressed up.
// Each can be saved to Outfits with one tap.

export function StyleItSheet({ piece, onClose }: { piece: Item; onClose: () => void }) {
  const [closet, setCloset] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    supabase().from("items").select("*").eq("owner_id", piece.owner_id)
      .then(({ data, error }) => (error ? setError(error.message) : setCloset((data ?? []) as Item[])));
  }, [piece.owner_id]);

  const looks = useMemo(() => (closet ? styleIt(piece, closet) : []), [closet, piece]);
  const urls = useSignedUrls(looks.flatMap((l) => l.pieces.map(displayPath)));

  const save = async (label: string, pieces: Item[]) => {
    setBusy(label); setError(null);
    const layout = pieces.reduce<LayoutEntry[]>((acc, it) => [...acc, slotFor(it.category, acc, it.id)], []);
    const { error } = await supabase().from("outfits").insert({
      owner_id: piece.owner_id, created_by: piece.owner_id, title: `${piece.name}: ${label.toLowerCase()}`.slice(0, 120),
      occasion: "", note: "", planned_for: null, layout, status: "saved",
    });
    setBusy(null);
    if (error) return setError(error.message);
    setSaved((s) => new Set(s).add(label));
  };

  return (
    <Sheet title="Style it 5 ways" labelledBy="style-it" onClose={onClose}
      footer={<button className="btn btn-ghost w-full justify-center" onClick={onClose}>Done</button>}>
      <div className="space-y-4 px-4 pb-2">
        <ErrorNote>{error}</ErrorNote>
        {!closet && !error && <div className="py-8"><Spinner /></div>}
        {closet && looks.length === 0 && (
          <p className="py-6 text-center text-sm text-mute">
            Not enough to go with it yet. Add a few more {piece.category === "top" ? "bottoms" : piece.category === "bottom" ? "tops" : "clothes"}, then try again. Pieces in the wash, in storage or being fixed are left out.
          </p>
        )}
        {looks.length > 0 && looks.length < 5 && (
          <p className="text-sm text-mute">Your closet makes {looks.length} different look{looks.length === 1 ? "" : "s"} with it so far.</p>
        )}
        {looks.map((l) => (
          <section key={l.label} className="rounded-2xl bg-chalk/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="min-w-0 font-semibold">{l.label}</h3>
              {saved.has(l.label)
                ? <span className="shrink-0 rounded-full bg-ok-soft px-3 py-1 text-xs font-medium text-ok" role="status">Saved to Outfits</span>
                : <button className="btn btn-ghost btn-sm shrink-0" disabled={busy !== null} onClick={() => save(l.label, l.pieces)}>{busy === l.label ? "Saving…" : "Save"}</button>}
            </div>
            <ul className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
              {l.pieces.map((p) => (
                <li key={p.id} className="min-w-0">
                  <div className={`stage grid aspect-square place-items-center overflow-hidden rounded-xl ${p.id === piece.id ? "ring-2 ring-cobalt" : ""}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {urls[displayPath(p)] && <img loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} src={urls[displayPath(p)]} alt="" className="h-full w-full object-contain p-1" />}
                  </div>
                  <p className="mt-1 truncate text-[11px] text-mute" title={p.name}>{p.name}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
