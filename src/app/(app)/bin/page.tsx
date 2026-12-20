"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Empty, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { BIN_DAYS, binContents, daysLeft, deleteForGood, restoreFromBin } from "@/lib/bin";
import { displayPath, type Item, type Outfit } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";

// Me → Recently deleted: pieces and outfits deleted in the last 30 days, to bring back or delete for good.

type Row = { kind: "item" | "outfit"; id: string; title: string; sub: string; when: string; photo: string | null };

export default function BinPage() {
  const [bin, setBin] = useState<{ items: Item[]; outfits: Outfit[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => { binContents().then(setBin).catch((e) => setError((e as Error).message)); }, []);
  useEffect(load, [load]);

  const rows: Row[] = useMemo(() => !bin ? [] : [
    ...bin.items.map((i) => ({ kind: "item" as const, id: i.id, title: i.name, sub: "Piece", when: i.deleted_at!, photo: displayPath(i) })),
    ...bin.outfits.map((o) => ({ kind: "outfit" as const, id: o.id, title: o.title || "Outfit", sub: `Outfit, ${o.layout.length} piece${o.layout.length === 1 ? "" : "s"}`, when: o.deleted_at!, photo: null })),
  ].sort((a, b) => b.when.localeCompare(a.when)), [bin]);
  const urls = useSignedUrls(rows.map((r) => r.photo).filter(Boolean) as string[]);

  const act = async (key: string, fn: () => Promise<void>, message: string) => {
    setBusy(key); setError(null); setSure(null);
    try { await fn(); setDone(message); load(); } catch (e) { setError((e as Error).message); }
    setBusy(null);
  };
  const emptyAll = () => act("all", async () => {
    if (bin!.items.length) await deleteForGood("item", bin!.items.map((i) => i.id));
    if (bin!.outfits.length) await deleteForGood("outfit", bin!.outfits.map((o) => o.id));
  }, "Recently deleted is empty.");

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>Recently deleted</PageTitle>
      <p className="-mt-2 text-mute">Deleted pieces and outfits wait here for {BIN_DAYS} days, then they&apos;re gone for good, with their photos.</p>
      <ErrorNote>{error}</ErrorNote>
      {done && <p className="mt-3 rounded-xl bg-ok-soft px-4 py-2.5 text-sm text-ink" role="status">{done}</p>}
      {!bin && !error && <div className="mt-10"><Spinner /></div>}
      {bin && rows.length === 0 && <div className="mt-6"><Empty title="Nothing here" body="When you delete a piece or an outfit, you can bring it back from here for 30 days." /></div>}
      {rows.length > 0 && (
        <>
          <ul className="mt-5 space-y-3">
            {rows.map((r) => {
              const key = `${r.kind}:${r.id}`, left = daysLeft(r.when);
              return (
                <li key={key} className="flex items-center gap-3 rounded-2xl bg-paper p-3">
                  <span className="stage grid h-16 w-14 shrink-0 place-items-center overflow-hidden rounded-xl">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {r.photo && urls[r.photo] ? <img loading="lazy" decoding="async" src={urls[r.photo]} alt="" className="h-full w-full object-contain" /> : (
                      <svg viewBox="0 0 24 24" className="h-6 w-6 text-mute" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.title}</span>
                    <span className="block text-sm text-mute">{r.sub}, {left === 0 ? "goes today" : `${left} day${left === 1 ? "" : "s"} left`}</span>
                  </span>
                  <span className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                    <button className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => act(key, () => restoreFromBin(r.kind, [r.id]), `“${r.title}” is back.`)}>Restore</button>
                    <button className={`btn btn-sm ${sure === key ? "btn-danger" : "btn-ghost"}`} disabled={Boolean(busy)} onBlur={() => setSure(null)}
                      onClick={() => (sure === key ? act(key, () => deleteForGood(r.kind, [r.id]), `“${r.title}” is deleted for good.`) : setSure(key))}>
                      {sure === key ? "Sure?" : "Delete"}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
          <button className={`btn mt-5 w-full justify-center ${sure === "all" ? "btn-danger" : "btn-ghost"}`} disabled={Boolean(busy)} onBlur={() => setSure(null)}
            onClick={() => (sure === "all" ? emptyAll() : setSure("all"))}>
            {busy === "all" ? "Deleting…" : sure === "all" ? `Tap again to delete all ${rows.length} for good` : "Empty Recently deleted"}
          </button>
        </>
      )}
    </div>
  );
}
