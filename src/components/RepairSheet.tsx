"use client";

import { useState } from "react";
import { DatePicker, Sheet } from "@/components/Picker";
import { ErrorNote } from "@/components/ui";
import { FIXES, saveRepair, type Repair } from "@/lib/repairs";
import type { Item } from "@/lib/types";
import { localDay } from "@/lib/wear";

// "Needs fixing": what's wrong, whether it's at the tailor yet, where, and when to pick it up.

export function RepairSheet({ item, repair, onSaved, onClose }: {
  item: Item; repair: Repair | null; onSaved: (r: Repair, since: string) => void; onClose: () => void;
}) {
  const [what, setWhat] = useState(repair?.what ?? "");
  const [atShop, setAtShop] = useState(repair?.at_shop ?? false);
  const [shop, setShop] = useState(repair?.shop ?? "");
  const [due, setDue] = useState(repair?.due ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tags = what.split(/,\s*/).filter(Boolean);
  const toggle = (f: string) => setWhat((w) => {
    const list = w.split(/,\s*/).filter(Boolean);
    return (list.includes(f) ? list.filter((x) => x !== f) : [...list, f]).join(", ");
  });
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const r = { what, shop: atShop ? shop : "", at_shop: atShop, due: atShop ? due || null : null };
      const since = await saveRepair(item, r, localDay());
      onSaved({ item_id: item.id, ...r }, since);
      onClose();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <Sheet title={repair ? "Repair details" : "Needs fixing"} labelledBy="repair-sheet" onClose={onClose}
      footer={<>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      </>}>
      <div className="space-y-5 px-4 pb-2">
        <p className="text-sm text-mute">It stays in your closet, but outfit ideas skip it until it&apos;s fixed. Friends only see that it&apos;s being fixed.</p>
        <section>
          <h3 className="text-sm font-semibold">What needs doing?</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {FIXES.map((f) => <button key={f} type="button" className="chip" aria-pressed={tags.includes(f)} onClick={() => toggle(f)}>{f}</button>)}
          </div>
          <input className="field mt-2" value={what} maxLength={200} onChange={(e) => setWhat(e.target.value)} placeholder="Or describe it…" aria-label="What needs doing" />
        </section>
        <section>
          <h3 className="text-sm font-semibold">Where is it?</h3>
          <div className="mt-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Where is it">
            <button type="button" role="radio" aria-checked={!atShop} aria-pressed={!atShop} className="chip justify-center" onClick={() => setAtShop(false)}>Still at home</button>
            <button type="button" role="radio" aria-checked={atShop} aria-pressed={atShop} className="chip justify-center" onClick={() => setAtShop(true)}>At the tailor</button>
          </div>
          {atShop && (
            <div className="mt-3 space-y-3">
              <input className="field" value={shop} maxLength={80} onChange={(e) => setShop(e.target.value)} placeholder="Which shop…" aria-label="Which shop" />
              <DatePicker label="Pick it up on" placeholder="Pick-up day (optional)" value={due} onChange={setDue} />
              <p className="text-xs text-mute">You&apos;ll get a reminder the evening before.</p>
            </div>
          )}
        </section>
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Sheet>
  );
}
