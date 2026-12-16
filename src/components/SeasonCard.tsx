"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ErrorNote } from "@/components/ui";
import { seasonChange, seasonNow } from "@/lib/seasons";
import { supabase } from "@/lib/supabase";
import type { Item } from "@/lib/types";

// On Today, at the change of season: bring out what's in storage for this season, and put away
// what only suits other seasons. Asked once a season (per device), and only when there's something to do.

const NAME = { spring: "Spring", summer: "Summer", autumn: "Autumn", winter: "Winter" } as const;
const list = (items: Item[]) => {
  const names = items.slice(0, 3).map((i) => i.name);
  return items.length > 3 ? `${names.join(", ")} and ${items.length - 3} more` : names.join(items.length === 2 ? " and " : ", ");
};

export function SeasonCard({ items, uid, onChange }: { items: Item[]; uid: string; onChange: (ids: string[], storedAt: string | null) => void }) {
  const season = seasonNow();
  const now = new Date();
  const key = `hangtag-season:${uid}:${now.getFullYear() - (now.getMonth() < 2 ? 1 : 0)}-${season}`; // one winter spans New Year
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === "done"; } catch { return false; } });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { bringOut, putAway } = useMemo(() => seasonChange(items, season), [items, season]);

  const showPutAway = putAway.length >= 3; // a couple of pieces isn't worth asking about
  if (hidden || (!bringOut.length && !showPutAway)) return null;
  const done = () => { try { localStorage.setItem(key, "done"); } catch { /* no storage */ } setHidden(true); };

  const move = async (pieces: Item[], away: boolean) => {
    setBusy(true); setError(null);
    const storedAt = away ? new Date().toLocaleDateString("en-CA") : null;
    const ids = pieces.map((i) => i.id);
    const { error } = await supabase().from("items").update({ stored_at: storedAt }).in("id", ids).eq("owner_id", uid);
    setBusy(false);
    if (error) return setError(error.message);
    onChange(ids, storedAt);
  };

  return (
    <section className="mb-5 rounded-2xl bg-paper p-4" aria-label="Change of season">
      <p className="font-semibold">{NAME[season]} is here</p>
      {bringOut.length > 0 && (
        <div className="mt-2">
          <p className="text-sm text-mute">In storage, and right for {season}: {list(bringOut)}.</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => move(bringOut, false)}>Bring {bringOut.length === 1 ? "it" : bringOut.length === 2 ? "both" : `all ${bringOut.length}`} out</button>
            <Link className="btn btn-ghost btn-sm" href="/closet?show=stored">Show me</Link>
          </div>
        </div>
      )}
      {showPutAway && (
        <div className={bringOut.length ? "mt-4 border-t border-line/70 pt-3" : "mt-2"}>
          <p className="text-sm text-mute">Only for other seasons: {list(putAway)}. Put them away so outfit ideas skip them?</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => move(putAway, true)}>Put {putAway.length} away</button>
          </div>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      <button className="btn btn-ghost btn-sm mt-3" onClick={done}>Not now</button>
    </section>
  );
}
