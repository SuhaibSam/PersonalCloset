"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { prepFor } from "@/lib/prep";
import { supabase } from "@/lib/supabase";
import { displayPath, type Item, type Outfit } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { localDay } from "@/lib/wear";

// On Today, from 5pm: "Tonight's prep" for the outfit planned for tomorrow. What to iron or steam,
// what's still in the wash, at the tailor or in storage, as a checklist you tick off (kept on this phone).

const EVENING_FROM = 17;

export function PrepCard({ uid, items }: { uid: string; items: Item[] }) {
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [styles, setStyles] = useState<Map<string, string>>(new Map()); // outfit id → hijab style name
  const now = new Date();
  const tomorrow = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const evening = now.getHours() >= EVENING_FROM;
  const key = `hangtag-prep:${uid}:${tomorrow}`;
  const [done, setDone] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { return new Set(); } });

  useEffect(() => {
    if (!evening) return;
    (async () => {
      const db = supabase();
      const { data } = await db.from("outfits").select("*").eq("owner_id", uid).eq("planned_for", tomorrow).in("status", ["saved", "accepted"]);
      const list = (data ?? []) as Outfit[];
      setOutfits(list);
      if (!list.length) return;
      // the hijab style picked for each (if any)
      const { data: links } = await db.from("outfit_styles").select("outfit_id, style_id").in("outfit_id", list.map((o) => o.id));
      if (!links?.length) return;
      const { data: named } = await db.from("hijab_styles").select("id, name").in("id", links.map((l) => l.style_id as string));
      const names = new Map((named ?? []).map((n) => [n.id as string, n.name as string]));
      setStyles(new Map(links.map((l): [string, string] => [l.outfit_id as string, names.get(l.style_id as string) ?? ""]).filter(([, n]) => n)));
    })();
  }, [uid, tomorrow, evening]);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const plans = useMemo(() => outfits.map((o) => {
    const pieces = o.layout.map((l) => byId.get(l.item_id)).filter((i): i is Item => Boolean(i));
    return { outfit: o, pieces, tasks: prepFor(pieces), style: styles.get(o.id) ?? null };
  }).filter((p) => p.pieces.length), [outfits, byId, styles]);
  const urls = useSignedUrls(plans.flatMap((p) => p.pieces.slice(0, 6).map(displayPath)));

  if (!evening || !plans.length) return null;
  const toggle = (id: string) => setDone((d) => {
    const n = new Set(d);
    if (n.has(id)) n.delete(id); else n.add(id);
    try { localStorage.setItem(key, JSON.stringify([...n])); } catch { /* no storage */ }
    return n;
  });

  return (
    <section className="mb-5 rounded-2xl bg-paper p-4" aria-label="Tonight's prep">
      <div className="flex items-center gap-2">
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-cobalt" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>
        <h2 className="font-semibold">Tonight&apos;s prep</h2>
      </div>
      {plans.map(({ outfit, pieces, tasks, style }) => {
        const left = tasks.filter((t) => !done.has(t.id)).length;
        return (
          <div key={outfit.id} className="mt-3">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 text-sm text-mute [overflow-wrap:anywhere]">
                For tomorrow: <b className="font-semibold text-ink">{outfit.title || "your outfit"}</b>
                {tasks.length > 0 && (left ? `. ${left} thing${left === 1 ? "" : "s"} to do.` : ". All done.")}
              </p>
              <Link href={`/outfits/edit?id=${outfit.id}`} className="btn btn-ghost btn-sm shrink-0">Open</Link>
            </div>
            <ul className="mt-2 flex gap-1.5 overflow-hidden" aria-hidden="true">
              {pieces.slice(0, 6).map((p) => (
                <li key={p.id} className="stage grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {urls[displayPath(p)] && <img src={urls[displayPath(p)]} alt="" className="h-full w-full object-contain p-0.5" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />}
                </li>
              ))}
            </ul>
            {tasks.length === 0 && !style ? (
              <p className="mt-2 text-sm">Nothing to do: everything&apos;s clean and ready.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {tasks.map((t) => (
                  <li key={t.id}>
                    <label className="flex cursor-pointer items-start gap-3 rounded-lg px-1 py-1.5 hover:bg-chalk/60">
                      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-cobalt)]" checked={done.has(t.id)} onChange={() => toggle(t.id)} />
                      <span className={`min-w-0 text-sm [overflow-wrap:anywhere] ${done.has(t.id) ? "text-mute line-through" : ""}`}>{t.text}</span>
                    </label>
                  </li>
                ))}
                {style && <li className="px-1 py-1.5 text-sm"><span className="text-mute">Hijab style:</span> {style}</li>}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}
