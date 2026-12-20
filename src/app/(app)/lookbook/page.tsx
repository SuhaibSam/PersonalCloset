"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Sheet } from "@/components/Picker";
import { Empty, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { dayLabel } from "@/lib/events";
import { deleteSelfie, mySelfies, type Selfie } from "@/lib/selfies";
import { useSignedUrls } from "@/lib/useSignedUrls";

// Me → Lookbook: your wear-it selfies, newest first, grouped by month. Private to you.

const month = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });

export default function LookbookPage() {
  const [list, setList] = useState<Selfie[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Selfie | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { mySelfies().then(setList).catch((e) => setError((e as Error).message)); }, []);
  useEffect(load, [load]);
  const urls = useSignedUrls((list ?? []).map((s) => s.path));
  const groups = useMemo(() => {
    const m = new Map<string, Selfie[]>();
    for (const s of list ?? []) m.set(month(s.day), [...(m.get(month(s.day)) ?? []), s]);
    return [...m];
  }, [list]);

  const close = () => { setOpen(null); setSure(false); };
  const remove = async () => {
    if (!open) return;
    setBusy(true);
    try { await deleteSelfie(open); setList((l) => l?.filter((s) => s.id !== open.id) ?? l); close(); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>Lookbook</PageTitle>
      <p className="-mt-2 text-mute">Mirror photos of how you wore your outfits. Only you can see them.</p>
      <ErrorNote>{error}</ErrorNote>
      {!list && !error && <div className="mt-10"><Spinner /></div>}
      {list && list.length === 0 && (
        <div className="mt-6"><Empty title="No photos yet" body="When you tap “I wore this” on an outfit, you can add a mirror photo. They're kept here, just for you." href="/outfits" cta="Go to outfits" /></div>
      )}
      {groups.map(([m, photos]) => (
        <section key={m} className="mt-6">
          <h2 className="mb-2 font-semibold">{m}</h2>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {photos.map((s) => (
              <li key={s.id}>
                <button className="stage block aspect-[3/4] w-full overflow-hidden rounded-xl" onClick={() => setOpen(s)} aria-label={`${s.title || "Outfit"}, ${dayLabel(s.day)}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {urls[s.path] && <img loading="lazy" decoding="async" src={urls[s.path]} alt="" className="h-full w-full object-cover" />}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {open && (
        <Sheet title={open.title || "Outfit"} labelledBy="lookbook-photo" onClose={close}
          footer={<>
            <button className={`btn ${sure ? "btn-danger" : "btn-ghost"}`} disabled={busy} onClick={() => (sure ? remove() : setSure(true))}>{sure ? "Tap again to delete" : "Delete photo"}</button>
            <button className="btn btn-primary" onClick={close}>Done</button>
          </>}>
          <div className="px-3 pb-2">
            <p className="mb-2 text-sm text-mute">{dayLabel(open.day)}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {urls[open.path] && <img src={urls[open.path]} alt={`How you wore ${open.title || "it"}`} width={1200} height={1600} className="mx-auto h-auto max-h-[60dvh] w-auto max-w-full rounded-xl object-contain" />}
          </div>
        </Sheet>
      )}
    </div>
  );
}
