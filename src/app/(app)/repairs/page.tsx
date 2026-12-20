"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { RepairSheet } from "@/components/RepairSheet";
import { Empty, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { dueLabel, myRepairs, repairDone, type Repair } from "@/lib/repairs";
import { supabase } from "@/lib/supabase";
import { displayPath, type Item } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { localDay } from "@/lib/wear";

// Me → Tailor and repairs: everything away being fixed, the ones to pick up first.

export default function RepairsPage() {
  const { session } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [repairs, setRepairs] = useState<Map<string, Repair>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const today = localDay();

  useEffect(() => {
    if (!session) return;
    (async () => {
      const { data, error } = await supabase().from("items").select("*").eq("owner_id", session.user.id).not("repair_since", "is", null);
      if (error) return setError(error.message);
      try { setRepairs(new Map((await myRepairs()).map((r) => [r.item_id, r]))); } catch (e) { setError((e as Error).message); }
      setItems((data ?? []) as Item[]);
    })();
  }, [session]);

  // at the tailor first, soonest pick-up first; then the ones still at home
  const list = useMemo(() => (items ?? []).slice().sort((a, b) => {
    const ra = repairs.get(a.id), rb = repairs.get(b.id);
    if (Boolean(ra?.at_shop) !== Boolean(rb?.at_shop)) return ra?.at_shop ? -1 : 1;
    return (ra?.due ?? "9999").localeCompare(rb?.due ?? "9999") || (a.repair_since ?? "").localeCompare(b.repair_since ?? "");
  }), [items, repairs]);
  const urls = useSignedUrls(list.map(displayPath));

  const fixed = async (item: Item) => {
    setBusy(item.id);
    try { await repairDone(item); setItems((l) => l?.filter((i) => i.id !== item.id) ?? l); }
    catch (e) { setError((e as Error).message); }
    setBusy(null);
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>Tailor and repairs</PageTitle>
      <p className="-mt-2 text-mute">Pieces being fixed. Outfit ideas skip them until they&apos;re back.</p>
      <ErrorNote>{error}</ErrorNote>
      {!items && !error && <div className="mt-10"><Spinner /></div>}
      {items && items.length === 0 && (
        <div className="mt-6"><Empty title="Nothing to fix" body="Missing a button or need a hem taken up? Open the piece and tap Needs fixing. It'll wait here until it's done." href="/closet" cta="Go to your closet" /></div>
      )}
      <ul className="mt-5 space-y-3">
        {list.map((item) => {
          const r = repairs.get(item.id);
          const due = dueLabel(r?.due ?? null, today);
          return (
            <li key={item.id} className="flex gap-3 rounded-2xl bg-paper p-3">
              <Link href={`/item/${item.id}`} className="stage grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl" aria-label={item.name}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {urls[displayPath(item)] && <img loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} src={urls[displayPath(item)]} alt="" className="h-full w-full object-contain p-1" />}
              </Link>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">{item.name}</p>
                <p className="text-sm text-mute [overflow-wrap:anywhere]">{r?.what || "Needs fixing"}</p>
                <p className="mt-0.5 text-sm">
                  {r?.at_shop ? <>At {r.shop || "the tailor"}</> : <>Still at home</>}
                  {due && <span className={due.late ? "font-semibold text-err" : "text-mute"}>. {due.text}</span>}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button className="btn btn-ghost btn-sm" onClick={() => setEditing(item)}>Edit</button>
                  <button className="btn btn-primary btn-sm" disabled={busy === item.id} onClick={() => fixed(item)}>It&apos;s fixed</button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {editing && (
        <RepairSheet item={editing} repair={repairs.get(editing.id) ?? null} onClose={() => setEditing(null)}
          onSaved={(r) => setRepairs((m) => new Map(m).set(r.item_id, r))} />
      )}
    </div>
  );
}
