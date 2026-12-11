"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { displayPath, type Item } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { removePhotos } from "@/lib/photos";
import { localDay } from "@/lib/wear";
import { Empty, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { ask } from "@/components/Ask";
import { listingPicture } from "@/lib/listing";
import { sharePicture } from "@/lib/shareOutfit";

// Me → Clear out: pieces not worn in 6 months, one decision each. Keep (asked again in
// 6 months), donate, sell or give away. Once a piece has really gone, take it out of the closet.

const MONTHS = 6;
type Leaving = NonNullable<Item["leaving"]>;
const LABEL: Record<Leaving, string> = { donate: "To donate", sell: "To sell", give: "To give away" };

const monthsAgo = (d: string) => Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / (30.4 * 86_400_000)));
const addMonths = (n: number) => { const d = new Date(); d.setMonth(d.getMonth() + n); return localDay(d); };

export default function ClearOutPage() {
  const { session } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [giving, setGiving] = useState<string | null>(null); // the piece being given: asks who to
  const [to, setTo] = useState("");

  useEffect(() => {
    if (!session) return;
    supabase().from("items").select("*").eq("owner_id", session.user.id).then(({ data }) => setItems((data ?? []) as Item[]));
  }, [session]);

  const today = localDay();
  const cutoff = (() => { const d = new Date(); d.setMonth(d.getMonth() - MONTHS); return d.toISOString(); })();
  const { decide, leaving } = useMemo(() => {
    const list = items ?? [];
    return {
      decide: list
        .filter((i) => !i.leaving && (!i.keep_until || i.keep_until <= today))
        .filter((i) => (i.last_worn ? i.last_worn < cutoff.slice(0, 10) : i.created_at < cutoff))
        .sort((a, b) => (a.last_worn ?? a.created_at).localeCompare(b.last_worn ?? b.created_at)),
      leaving: list.filter((i) => i.leaving),
    };
  }, [items, today, cutoff]);
  const urls = useSignedUrls([...decide, ...leaving].map(displayPath));

  async function patch(i: Item, p: Partial<Item>) {
    setBusy(i.id); setError("");
    const { error } = await supabase().from("items").update(p).eq("id", i.id);
    setBusy(null);
    if (error) return setError(error.message);
    setItems((list) => list?.map((x) => (x.id === i.id ? { ...x, ...p } : x)) ?? list);
  }

  async function gone(i: Item) {
    const how = i.leaving === "sell" ? "sold" : i.leaving === "give" ? `given${i.leaving_note ? ` to ${i.leaving_note}` : " away"}` : "donated";
    if (!(await ask(`Has “${i.name}” been ${how}? It comes out of your closet, with its photos.`, { yes: "Yes, it's gone", danger: true }))) return;
    setBusy(i.id); setError("");
    const { error } = await supabase().from("items").delete().eq("id", i.id);
    if (error) { setBusy(null); return setError(error.message); }
    await removePhotos([i.image_path, i.original_path, i.studio_path, i.back_path, i.back_original_path]);
    setBusy(null);
    setItems((list) => list?.filter((x) => x.id !== i.id) ?? list);
  }

  async function listing(i: Item) {
    setBusy(i.id); setError("");
    try { await sharePicture(await listingPicture(i), i.name); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  }

  if (!items) return <Spinner label="Opening your closet…" />;

  const photo = (i: Item) => (
    <Link href={`/item/${i.id}`} className="stage block aspect-square w-24 shrink-0 overflow-hidden rounded-xl">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {urls[displayPath(i)] && <img src={urls[displayPath(i)]} alt={i.name} className="h-full w-full object-contain p-2" />}
    </Link>
  );

  return (
    <div>
      <PageTitle>Clear out</PageTitle>
      <p className="-mt-2 mb-6 max-w-prose text-mute">Pieces you haven&apos;t worn in {MONTHS} months. Keep them, or let them go to someone who will.</p>
      <ErrorNote>{error}</ErrorNote>

      <section className="mb-10">
        <h2 className="mb-3 text-xl font-bold">To decide{decide.length ? ` (${decide.length})` : ""}</h2>
        {decide.length === 0 ? (
          <Empty title="Nothing to clear out" body={`Everything in your closet has been worn in the last ${MONTHS} months, or you chose to keep it.`} />
        ) : (
          <ul className="space-y-3">
            {decide.map((i) => (
              <li key={i.id} className="rounded-2xl bg-paper p-3">
                <div className="flex gap-3">
                  {photo(i)}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-tight">{i.name}</p>
                    <p className="mt-0.5 text-sm text-mute">
                      {i.last_worn
                        ? `Last worn ${monthsAgo(i.last_worn)} months ago${i.wear_count ? `, ${i.wear_count} ${i.wear_count === 1 ? "wear" : "wears"} in all` : ""}.`
                        : i.wear_count
                          ? `Not worn recently. Added ${monthsAgo(i.created_at)} months ago, ${i.wear_count} ${i.wear_count === 1 ? "wear" : "wears"} in all.`
                          : `Never worn. Added ${monthsAgo(i.created_at)} months ago.`}
                    </p>
                  </div>
                </div>
                {giving === i.id ? (
                  <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); patch(i, { leaving: "give", leaving_note: to.trim().slice(0, 60) || null }); setGiving(null); setTo(""); }}>
                    <input className="field min-w-0 flex-1" placeholder="Who to? (optional)" value={to} maxLength={60} onChange={(e) => setTo(e.target.value)} autoFocus />
                    <button className="btn btn-primary">Give away</button>
                    <button type="button" className="btn btn-ghost" onClick={() => { setGiving(null); setTo(""); }}>Cancel</button>
                  </form>
                ) : (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <button className="btn btn-ghost" disabled={busy === i.id} onClick={() => patch(i, { keep_until: addMonths(MONTHS) })}>Keep</button>
                    <button className="btn btn-ghost" disabled={busy === i.id} onClick={() => patch(i, { leaving: "donate", leaving_note: null })}>Donate</button>
                    <button className="btn btn-ghost" disabled={busy === i.id} onClick={() => patch(i, { leaving: "sell", leaving_note: null })}>Sell</button>
                    <button className="btn btn-ghost" disabled={busy === i.id} onClick={() => setGiving(i.id)}>Give away</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {leaving.length > 0 && (
        <section>
          <h2 className="text-xl font-bold">On their way out ({leaving.length})</h2>
          <p className="mb-3 text-sm text-mute">They stay in your closet until they&apos;re gone, so nothing is lost if you change your mind. Outfit ideas skip them.</p>
          <ul className="space-y-3">
            {leaving.map((i) => (
              <li key={i.id} className="rounded-2xl bg-paper p-3">
                <div className="flex gap-3">
                  {photo(i)}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-tight">{i.name}</p>
                    <p className="mt-0.5 text-sm text-mute">{LABEL[i.leaving!]}{i.leaving === "give" && i.leaving_note ? `: ${i.leaving_note}` : ""}</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {i.leaving === "sell" && (
                    <button className="btn btn-ghost btn-sm" disabled={busy === i.id} onClick={() => listing(i)}>{busy === i.id ? "Making…" : "Picture for selling"}</button>
                  )}
                  <button className="btn btn-primary btn-sm" disabled={busy === i.id} onClick={() => gone(i)}>It&apos;s gone</button>
                  <button className="btn btn-ghost btn-sm" disabled={busy === i.id} onClick={() => patch(i, { leaving: null, leaving_note: null, keep_until: addMonths(MONTHS) })}>Keep it after all</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
