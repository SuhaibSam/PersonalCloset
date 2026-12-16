"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BulkEdit } from "@/components/BulkEdit";
import { ClosetBrowser } from "@/components/ClosetBrowser";
import { markClean } from "@/lib/laundry";
import { Empty, PageTitle, Spinner } from "@/components/ui";
import { aiStatus, cachedAiStatus, type AiStatus } from "@/lib/ai";
import { useAuth } from "@/lib/auth";
import { isBudgetError, redrawItem } from "@/lib/redrawItem";
import { supabase } from "@/lib/supabase";
import type { Item } from "@/lib/types";

const AED_PER_REDRAW = 0.15;
const AT_ONCE = 3;

type Run = { total: number; done: number; ok: number; failed: { name: string; error: string }[]; stopped?: string; finished: boolean };

export default function ClosetPage() {
  const { session, profile } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [ai, setAi] = useState<AiStatus>(() => cachedAiStatus() ?? { enabled: false });
  const [run, setRun] = useState<Run | null>(null);
  const shown = useRef<Item[]>([]);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!session) return;
    supabase().from("items").select("*").eq("owner_id", session.user.id).order("created_at", { ascending: false })
      .then(({ data }) => setItems(data ?? []));
    aiStatus().then(setAi);
  }, [session]);

  const toggle = (it: Item) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(it.id)) n.delete(it.id); else n.add(it.id);
    return n;
  });
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); setRun(null); };

  async function redrawSelected() {
    if (!session || !items) return;
    const queue = items.filter((i) => selected.has(i.id));
    const state: Run = { total: queue.length, done: 0, ok: 0, failed: [], finished: false };
    setRun({ ...state });
    let stop = "";
    let next = 0;
    // a few at a time; each finished item updates the closet straight away
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
      while (next < queue.length && !stop) {
        const item = queue[next++];
        try {
          const updated = await redrawItem(item, session.access_token);
          setItems((list) => list?.map((x) => (x.id === updated.id ? updated : x)) ?? null);
          setSelected((s) => { const n = new Set(s); n.delete(item.id); return n; });
          state.ok++;
        } catch (e) {
          if (isBudgetError(e)) stop = "This month's AI budget is used up. The rest weren't redrawn.";
          else state.failed.push({ name: item.name, error: (e as Error).message });
        }
        state.done++;
        setRun({ ...state, stopped: stop || undefined });
      }
    }));
    setRun({ ...state, stopped: stop || undefined, finished: true });
    aiStatus().then(setAi);
  }

  const first = profile?.display_name?.split(" ")[0];
  const count = selected.size;
  const busy = Boolean(run && !run.finished);
  const left = ai.limit !== undefined && ai.spent !== undefined ? Math.max(0, (ai.limit - ai.spent) * 3.6725) : null;
  const cost = count * AED_PER_REDRAW;

  return (
    <>
      <PageTitle
        action={items && items.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {selecting
              ? <button className="btn btn-ghost" onClick={stopSelecting} disabled={busy}>Done</button>
              : <button className="btn btn-ghost" onClick={() => setSelecting(true)}>Select</button>}

            <Link href="/add" className="btn btn-primary hidden md:inline-flex">+ Add clothes</Link>
          </div>
        )}
      >
        {first ? `${first}'s closet` : "Your closet"}
      </PageTitle>

      {/* shortcuts, always visible (no hidden menu) */}
      {!selecting && items && items.length > 0 && (
        <nav aria-label="More in your closet" className="mb-4 grid grid-cols-3 gap-2">
          {([
            ["/stats", "Wear stats", "M5 19V11M12 19V5M19 19v-6"],
            ["/designs", "My designs", "M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2 8 12.7 4 8.8 9.5 8z"],
            ["/fabric", "Fabric studio", "M4 7c3-3 5 3 8 0s5 3 8 0M4 12c3-3 5 3 8 0s5 3 8 0M4 17c3-3 5 3 8 0s5 3 8 0"],
          ] as const).map(([href, label, d]) => (
            <Link key={href} href={href} className="flex flex-col items-center justify-center gap-1 rounded-xl bg-paper px-1 py-2.5 text-[13px] font-medium leading-tight shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink)]">
              <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-mute" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
              <span className="whitespace-nowrap">{label}</span>
            </Link>
          ))}
        </nav>
      )}

      {items === null ? (
        <Spinner label="Loading your clothes…" />
      ) : items.length === 0 ? (
        <Empty
          title="Your rail is empty"
          body="Take a photo of a few pieces laid out on your bed, or of an outfit you're wearing. Each piece gets cut out and added here."
          href="/add"
          cta="Add your first clothes"
        />
      ) : (
        <>
          {selecting && !run && (
            <p className="mb-4 text-sm text-mute">Tap clothes to select them. Filters still work, and “Select all” picks everything shown.</p>
          )}
          <ClosetBrowser
            items={items}
            selectable={selecting}
            onPick={selecting ? (busy ? () => {} : toggle) : undefined}
            selectedIds={selecting ? selected : undefined}
            onShown={(s) => { shown.current = s; }}
            onClean={async (ids) => {
              await markClean(ids);
              setItems((list) => list?.map((i) => (ids.includes(i.id) ? { ...i, in_wash_since: null } : i)) ?? list);
            }}
          />
        </>
      )}

      {selecting && (
        <div className="sticky bottom-20 z-20 mt-8 rounded-2xl bg-ink p-3 pl-5 text-on-ink md:bottom-4">
          {run ? (
            <div className="space-y-2 py-1 pr-2" aria-live="polite">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span>{run.finished ? `Redrew ${run.ok} of ${run.total}` : `Redrawing ${run.done} of ${run.total}…`}</span>
                {run.finished && <button className="btn bg-paper !py-1.5 text-sm text-ink hover:bg-manila hover:text-on-manila" onClick={stopSelecting}>Done</button>}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-on-ink/20">
                <div className="h-full bg-on-ink transition-[width]" style={{ width: `${(run.done / Math.max(1, run.total)) * 100}%` }} />
              </div>
              {run.stopped && <p className="text-sm text-on-ink-warn">{run.stopped}</p>}
              {run.failed.map((f) => <p key={f.name} className="text-sm text-on-ink/70">{f.name}: {f.error}</p>)}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>{count} selected</span>
                <button className="btn btn-on-ink btn-sm" onClick={() => setSelected(new Set(shown.current.map((i) => i.id)))}>Select all</button>
                {count > 0 && <button className="btn btn-on-ink btn-sm" onClick={() => setSelected(new Set())}>Clear</button>}
              </div>
              <button className="btn bg-paper text-ink hover:bg-manila hover:text-on-manila" disabled={!count} onClick={() => setEditing(true)}>Edit {count || ""}</button>
              {ai.enabled ? (
                <button className="btn bg-paper text-ink hover:bg-manila hover:text-on-manila" disabled={!count} onClick={redrawSelected}>
                  Redraw {count || ""} {count > 0 && <span className="font-normal text-mute">≈ {cost.toFixed(cost < 10 ? 2 : 0)} AED</span>}
                </button>
              ) : (
                <span className="text-sm text-on-ink/70">AI redraw isn&apos;t available right now.</span>
              )}
              {editing && items && session && (
                <BulkEdit items={items.filter((i) => selected.has(i.id))} uid={session.user.id} onClose={() => setEditing(false)}
                  onChanged={(ids, patch) => setItems((list) => list?.map((i) => (ids.includes(i.id) ? { ...i, ...patch } : i)) ?? list)}
                  onDeleted={(ids) => { setItems((list) => list?.filter((i) => !ids.includes(i.id)) ?? list); setSelected(new Set()); }} />
              )}
              {left !== null && count > 0 && cost > left && (
                <p className="w-full text-sm text-on-ink-warn">That's more than this month's remaining budget (about {left.toFixed(0)} AED). Redrawing stops when it runs out.</p>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
