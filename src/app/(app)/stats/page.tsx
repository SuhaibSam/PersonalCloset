"use client";

import { swatch } from "@/lib/colourNames";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Empty, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { CATEGORIES } from "@/lib/constants";
import { supabase } from "@/lib/supabase";
import { displayPath, type Item } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";

const DAY = 86_400_000;

/** Wear stats: what you wear most, what you never wear, and what your closet is made of. */
export default function StatsPage() {
  const { session } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [outfitCount, setOutfitCount] = useState(0);

  useEffect(() => {
    if (!session) return;
    const db = supabase();
    db.from("items").select("*").eq("owner_id", session.user.id).then(({ data }) => setItems((data ?? []) as Item[]));
    db.from("outfits").select("id", { count: "exact", head: true }).eq("owner_id", session.user.id).then(({ count }) => setOutfitCount(count ?? 0));
  }, [session]);

  const s = useMemo(() => {
    if (!items) return null;
    const now = Date.now();
    const daysSince = (d: string | null) => (d ? Math.floor((now - new Date(d + "T00:00").getTime()) / DAY) : Infinity);
    const age = (i: Item) => Math.floor((now - new Date(i.created_at).getTime()) / DAY);
    const wears = items.reduce((a, i) => a + i.wear_count, 0);
    const worn = items.filter((i) => i.wear_count > 0);
    const most = [...worn].sort((a, b) => b.wear_count - a.wear_count).slice(0, 6);
    const never = items.filter((i) => i.wear_count === 0).sort((a, b) => age(b) - age(a));
    // not worn for 3 months, and owned for at least that long
    const sleeping = items.filter((i) => age(i) >= 90 && daysSince(i.last_worn) >= 90).sort((a, b) => daysSince(b.last_worn) - daysSince(a.last_worn));
    const thisMonth = items.filter((i) => daysSince(i.last_worn) < 30).length;
    const byCat = CATEGORIES.map((c) => {
      const list = items.filter((i) => i.category === c.id);
      return { id: c.id, label: c.label, count: list.length, wears: list.reduce((a, i) => a + i.wear_count, 0) };
    }).filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
    const colours = new Map<string, { name: string; hex: string; count: number }>();
    for (const i of items) {
      const name = (i.color ?? "").trim().toLowerCase();
      if (!name) continue;
      const c = colours.get(name) ?? { name, hex: swatch(i) ?? "#cccccc", count: 0 };
      c.count++;
      colours.set(name, c);
    }
    const byColour = [...colours.values()].sort((a, b) => b.count - a.count).slice(0, 10);
    const brands = new Map<string, number>();
    for (const i of items) if (i.brand) brands.set(i.brand, (brands.get(i.brand) ?? 0) + 1);
    const topBrands = [...brands.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { wears, worn, most, never, sleeping, thisMonth, byCat, byColour, topBrands, daysSince };
  }, [items]);

  const shownPaths = s ? [...s.most, ...s.sleeping.slice(0, 12), ...s.never.slice(0, 12)].map(displayPath) : [];
  const urls = useSignedUrls(shownPaths);

  if (!items || !s) return <Spinner label="Counting your clothes…" />;
  if (!items.length) return (<><PageTitle>Wear stats</PageTitle><Empty title="Nothing to count yet" body="Add clothes and tap “I wore this” on items or outfits, and your stats show up here." href="/add" cta="Add clothes" /></>);

  const pct = (n: number) => Math.round((n / Math.max(1, items.length)) * 100);
  const maxCat = Math.max(...s.byCat.map((c) => c.count));

  return (
    <div className="max-w-4xl">
      <PageTitle>Wear stats</PageTitle>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat n={items.length} label="pieces in your closet" />
        <Stat n={s.wears} label="times you've worn something" />
        <Stat n={`${pct(s.worn.length)}%`} label="of your closet has been worn" />
        <Stat n={s.thisMonth} label="pieces worn in the last 30 days" />
      </section>
      {s.wears === 0 && (
        <p className="mt-3 text-sm text-mute">Tap <b>I wore this</b> on an item or outfit (or <b>Wear this today</b> on today&apos;s ideas) and these numbers fill up.</p>
      )}

      {s.most.length > 0 && (
        <Section title="Your most worn" note="Your real favourites.">
          <Grid items={s.most} urls={urls} caption={(i) => `${i.wear_count}× worn`} />
        </Section>
      )}

      {s.sleeping.length > 0 && (
        <Section title="Not worn in 3 months" note={`${s.sleeping.length} piece${s.sleeping.length > 1 ? "s" : ""}. Wear them, lend them to a friend, or let them go.`}>
          <Grid items={s.sleeping.slice(0, 12)} urls={urls}
            caption={(i) => (i.last_worn ? `Last worn ${Math.round(s.daysSince(i.last_worn) / 30)} months ago` : "Never worn")} />
          <Link href="/clearout" className="btn btn-ghost mt-4">Clear out</Link>
        </Section>
      )}

      {s.never.length > 0 && (
        <Section title="Never worn" note={`${s.never.length} of ${items.length} pieces haven't been marked as worn yet.`}>
          <Grid items={s.never.slice(0, 12)} urls={urls} caption={(i) => `Added ${new Date(i.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`} />
        </Section>
      )}

      <Section title="What your closet is made of">
        <ul className="space-y-2.5">
          {s.byCat.map((c) => (
            <li key={c.id} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
              <span className="truncate">{c.label}</span>
              <span className="h-3 rounded-full bg-chalk">
                <span className="block h-3 rounded-full bg-cobalt" style={{ width: `${(c.count / maxCat) * 100}%` }} />
              </span>
              <span className="text-right tabular-nums text-mute">{c.count} <span className="hidden sm:inline">· worn {c.wears}×</span></span>
            </li>
          ))}
        </ul>
      </Section>

      {s.byColour.length > 0 && (
        <Section title="Your colours">
          <div className="flex flex-wrap gap-2">
            {s.byColour.map((c) => (
              <span key={c.name} className="inline-flex items-center gap-2 rounded-full bg-paper px-3 py-1.5 text-sm shadow-[inset_0_0_0_1px_var(--color-line)]">
                <span className="h-4 w-4 rounded-full ring-1 ring-black/15 dark:ring-2 dark:ring-white/45" style={{ background: c.hex }} />
                {c.name} <span className="text-mute">{c.count}</span>
              </span>
            ))}
          </div>
        </Section>
      )}

      {s.topBrands.length > 0 && (
        <Section title="Your brands">
          <p className="text-sm">{s.topBrands.map(([b, n]) => `${b} (${n})`).join(", ")}</p>
        </Section>
      )}

      <p className="mt-10 text-sm text-mute">You have {outfitCount} saved outfit{outfitCount === 1 ? "" : "s"}.</p>
    </div>
  );
}

function Stat({ n, label }: { n: number | string; label: string }) {
  return (
    <div className="rounded-2xl bg-paper p-4">
      <p className="font-display text-3xl font-extrabold tabular-nums">{n}</p>
      <p className="mt-1 text-sm leading-snug text-mute">{label}</p>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-bold">{title}</h2>
      {note && <p className="mt-1 text-sm text-mute">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Grid({ items, urls, caption }: { items: Item[]; urls: Record<string, string>; caption: (i: Item) => string }) {
  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
      {items.map((i) => (
        <li key={i.id}>
          <Link href={`/item/${i.id}`} className="block">
            <span className="stage block aspect-square overflow-hidden rounded-xl">
              {urls[displayPath(i)] && <img loading="lazy" decoding="async" src={urls[displayPath(i)]} alt="" className="garment h-full w-full object-contain p-2" />}
            </span>
            <span className="mt-1 block truncate text-xs font-medium">{i.name}</span>
            <span className="block truncate text-xs text-mute">{caption(i)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
