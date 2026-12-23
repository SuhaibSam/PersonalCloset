"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Empty, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { closetGaps } from "@/lib/gaps";
import { orphans } from "@/lib/styleIt";
import { supabase } from "@/lib/supabase";
import { bodyOf, displayPath, type Item } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";

// Me → Closet gaps: what's missing (worked out from what you own), what's out of balance,
// and pieces nothing in your closet goes with.

function Thumbs({ items, urls }: { items: Item[]; urls: Record<string, string> }) {
  const shown = items.slice(0, 4);
  return (
    <div className="mt-2 flex items-center gap-1.5">
      {shown.map((i) => (
        <span key={i.id} className="stage grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg" title={i.name}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {urls[displayPath(i)] && <img loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} src={urls[displayPath(i)]} alt="" className="h-full w-full object-contain p-0.5" />}
        </span>
      ))}
      {items.length > shown.length && <span className="ml-1 shrink-0 whitespace-nowrap text-xs text-mute">+{items.length - shown.length} more</span>}
    </div>
  );
}

export default function GapsPage() {
  const { session, profile } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    supabase().from("items").select("*").eq("owner_id", session.user.id)
      .then(({ data, error }) => (error ? setError(error.message) : setItems((data ?? []) as Item[])));
  }, [session]);

  const { gaps, balance } = useMemo(() => (items ? closetGaps(items, 5, bodyOf(profile?.avatar)) : { gaps: [], balance: [] }), [items, profile?.avatar]);
  const lonely = useMemo(() => (items ? orphans(items) : []), [items]);
  const urls = useSignedUrls([...gaps.flatMap((g) => g.goesWith.slice(0, 4)), ...lonely.map((o) => o.item)].map(displayPath));

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>Closet gaps</PageTitle>
      <p className="-mt-2 text-mute">What&apos;s missing, worked out from what you already own. A shopping list that gets more out of your closet.</p>
      <ErrorNote>{error}</ErrorNote>
      {!items && !error && <div className="mt-10"><Spinner /></div>}
      {items && items.length < 6 && (
        <div className="mt-6"><Empty title="Add a few more clothes first" body="With at least six pieces in your closet, HangTag can see what's missing." href="/add" cta="Add clothes" /></div>
      )}
      {items && items.length >= 6 && (
        <>
          {balance.length > 0 && (
            <section className="mt-6 rounded-2xl bg-manila p-4 text-on-manila">
              <h2 className="font-semibold">Out of balance</h2>
              <ul className="mt-2 space-y-2 text-sm">{balance.map((b) => <li key={b.text}>{b.text}</li>)}</ul>
            </section>
          )}

          <section className="mt-6">
            <h2 className="font-semibold">What would go furthest</h2>
            {gaps.length === 0 ? (
              <p className="mt-2 text-sm text-mute">Nothing obvious is missing. Your closet already covers the basics well.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {gaps.map((g) => (
                  <li key={g.kind} className="rounded-2xl bg-paper p-4">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 h-8 w-8 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-2 dark:ring-white/45" style={{ background: g.hex }} aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{g.kind}</p>
                        <p className="text-sm text-mute">Would go with {g.goesWith.length} of your pieces.{g.why ? ` ${g.why}` : ""}</p>
                      </div>
                    </div>
                    <Thumbs items={g.goesWith} urls={urls} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {lonely.length > 0 && (
            <section className="mt-8">
              <h2 className="font-semibold">Pieces nothing goes with</h2>
              <p className="mt-0.5 text-sm text-mute">By colour and how dressy they are. Maybe why they don&apos;t get worn.</p>
              <ul className="mt-3 divide-y divide-line/70 rounded-2xl bg-paper px-4">
                {lonely.map(({ item, why }) => (
                  <li key={item.id} className="flex items-center gap-3 py-3">
                    <span className="stage grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {urls[displayPath(item)] && <img loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} src={urls[displayPath(item)]} alt="" className="h-full w-full object-contain p-0.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.name}</span>
                      <span className="block text-xs text-mute">{why}</span>
                    </span>
                    <Link href={`/item/${item.id}`} className="btn btn-ghost btn-sm shrink-0">Open</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
