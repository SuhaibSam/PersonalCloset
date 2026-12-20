"use client";

import { BIN_DAYS, putInBin } from "@/lib/bin";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OutfitBoard } from "@/components/OutfitBoard";
import { ShareLookButton } from "@/components/ShareLookButton";
import { localDay, markWorn, unmarkWorn } from "@/lib/wear";
import { Empty, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { displayPath, personName, type Item, type Outfit, type Profile } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { AVATAR_ENABLED, AvatarView, type OutfitAvatarOptions } from "@/features/avatar"; // avatar add-on
import { ask, tell } from "@/components/Ask";
import { DidYouWearSheet, WearMemorySheet } from "@/components/EventFields";
import { forgetWear, knownPeople, myWears, rememberWear } from "@/lib/events";
import type { OutfitWear } from "@/lib/types";
import { useSearchParams } from "next/navigation";
import { updateWidget } from "@/lib/widget";
import { pollsApi, type PollView } from "@/lib/polls";

export default function OutfitsPage() {
  const { session, partner, refresh } = useAuth();
  const uid = session!.user.id;
  const [outfits, setOutfits] = useState<Outfit[] | null>(null);
  const [items, setItems] = useState<Record<string, Item>>({});
  const [people, setPeople] = useState<Record<string, Profile>>({});
  const [wears, setWears] = useState<OutfitWear[]>([]);
  const [memory, setMemory] = useState<Outfit | null>(null); // "where did you wear it?"
  const [asking, setAsking] = useState<{ o: Outfit; day: string } | null>(null); // from the evening notification
  const params = useSearchParams();

  const load = useCallback(async () => {
    const db = supabase();
    const { data } = await db.from("outfits").select("*").or(`owner_id.eq.${uid},created_by.eq.${uid}`).order("updated_at", { ascending: false });
    const list = (data ?? []) as Outfit[];
    const ids = [...new Set(list.flatMap((o) => o.layout.map((l) => l.item_id)))];
    const pids = [...new Set(list.flatMap((o) => [o.owner_id, o.created_by]))];
    const [{ data: its }, { data: profs }] = await Promise.all([
      ids.length ? db.from("items").select("*").in("id", ids) : Promise.resolve({ data: [] as Item[] }),
      db.from("profiles").select("*").in("id", pids.length ? pids : [uid]),
    ]);
    setItems(Object.fromEntries((its ?? []).map((i: Item) => [i.id, i])));
    setPeople(Object.fromEntries((profs ?? []).map((p: Profile) => [p.id, p])));
    setOutfits(list);
    myWears().then(setWears).catch(() => {});
    updateWidget(true); // planned outfits may have changed
  }, [uid]);

  useEffect(() => { load(); }, [load]);
  // friends' polls still waiting for a vote (shown on the "Help me choose" tile)
  const [pollsWaiting, setPollsWaiting] = useState(0);
  useEffect(() => {
    pollsApi<{ forMe: PollView[] }>().then((r) => setPollsWaiting(r.forMe.filter((p) => p.open && p.myVote === null).length)).catch(() => {});
  }, []);

  // opened from "Did you wear it today?": /outfits?wore=<outfit id>&day=YYYY-MM-DD
  const askedFor = params.get("wore");
  useEffect(() => {
    if (!askedFor || !outfits) return;
    const o = outfits.find((x) => x.id === askedFor && x.owner_id === uid);
    const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get("day") ?? "") ? params.get("day")! : localDay();
    if (o) setAsking({ o, day });
    history.replaceState(null, "", "/outfits");
  }, [askedFor, outfits]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = useMemo(() => knownPeople(wears, outfits ?? []), [wears, outfits]);

  const urls = useSignedUrls(Object.values(items).map(displayPath));

  const groups = useMemo(() => {
    const o = outfits ?? [];
    return {
      waiting: o.filter((x) => x.owner_id === uid && x.created_by !== uid && x.status === "suggested"),
      ideas: o.filter((x) => x.owner_id === uid && x.created_by !== uid && x.status === "idea"),
      mine: o.filter((x) => x.owner_id === uid && (x.status === "saved" || x.status === "accepted")),
      made: o.filter((x) => x.created_by === uid && x.owner_id !== uid),
      declined: o.filter((x) => x.owner_id === uid && x.created_by !== uid && x.status === "declined"),
    };
  }, [outfits, uid]);

  async function respond(o: Outfit, status: "accepted" | "declined", reply: string) {
    const { error } = await supabase().from("outfits").update({ status, reply }).eq("id", o.id);
    if (error) await tell(`Couldn't save your answer: ${error.message}`);
    await load(); await refresh();
  }
  async function wore(o: Outfit, undo = false) {
    const ids = o.layout.map((l) => l.item_id).filter((id) => items[id]?.owner_id === uid);
    const day = localDay();
    try {
      if (undo) { await unmarkWorn(ids); await forgetWear(o.id, day); }
      else {
        await markWorn(ids);
        await rememberWear({ id: o.id, title: o.title, item_ids: ids }, day, o.event ?? "", o.people ?? []);
        setMemory(o);
      }
    } catch (e) { await tell((e as Error).message); }
    await load();
  }
  async function remove(o: Outfit) {
    if (!(await ask(`Delete “${o.title}”? It goes to Recently deleted, where you can bring it back for ${BIN_DAYS} days.`, { yes: "Delete", danger: true }))) return;
    const { error } = await putInBin("outfit", [o.id]);
    if (error) await tell(`Couldn't delete it: ${error}`);
    await load(); await refresh();
  }

  if (!outfits) return <Spinner label="Loading outfits…" />;

  const sheets = (
    <>
      {asking && (
        <DidYouWearSheet title={asking.o.title} day={asking.day} onClose={() => setAsking(null)}
          onYes={async () => { const o = asking.o; setAsking(null); await wore(o); }} />
      )}
      {memory && (
        <WearMemorySheet title={memory.title} event={memory.event ?? ""} people={memory.people ?? []} known={known} onClose={() => setMemory(null)}
          selfie={{ uid, outfit: { id: memory.id, title: memory.title } }}
          onSave={async (event, ppl) => {
            const ids = memory.layout.map((l) => l.item_id).filter((id) => items[id]?.owner_id === uid);
            await rememberWear({ id: memory.id, title: memory.title, item_ids: ids }, localDay(), event, ppl);
            await load();
          }} />
      )}
    </>
  );

  const card = (o: Outfit) => (
    <OutfitCard key={o.id} o={o} uid={uid} items={items} urls={urls} people={people} onRespond={respond} onWore={wore} onRemove={remove} />
  );

  return (
    <>
      {sheets}
      <PageTitle
        action={
          <div className="flex flex-wrap gap-2">
            {partner && <Link href={`/outfits/edit?for=${partner.id}`} className="btn btn-rose">Make one for {personName(partner).split(" ")[0]}</Link>}
            <Link href="/outfits/edit" className="btn btn-primary">New outfit</Link>
          </div>
        }
      >
        Outfits
      </PageTitle>

      <div className="mb-8 grid grid-cols-2 gap-3">
        <Link href="/today" className="rounded-2xl bg-ink p-4 text-on-ink hover:bg-cobalt">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></svg>
          <span className="mt-2 block font-display font-bold leading-tight">What to wear today</span>
          <span className="block text-sm text-on-ink/70">For today&apos;s weather ›</span>
        </Link>
        <Link href="/tryon" className="rounded-2xl bg-paper p-4 shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink)]">
          <svg viewBox="0 0 24 24" className="h-6 w-6 text-mute" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>
          <span className="mt-2 block font-display font-bold leading-tight">Try before you buy</span>
          <span className="block text-sm text-mute">With your clothes ›</span>
        </Link>
        <Link href="/polls" className="col-span-2 flex items-center gap-3 rounded-2xl bg-paper p-4 shadow-[inset_0_0_0_1px_var(--color-line)] hover:shadow-[inset_0_0_0_1px_var(--color-ink)]">
          <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0 text-mute" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="7" height="16" rx="2" /><rect x="14" y="4" width="7" height="16" rx="2" /><path d="M5.5 14l1.5 1.5L9 12.5" /></svg>
          <span className="min-w-0 flex-1">
            <span className="block font-display font-bold leading-tight">Help me choose</span>
            <span className="block text-sm text-mute">Let friends vote between outfits ›</span>
          </span>
          {pollsWaiting > 0 && <span className="shrink-0 rounded-full bg-rose px-2.5 py-1 text-xs font-semibold text-on-ink">{pollsWaiting} to vote on</span>}
        </Link>
      </div>

      {groups.ideas.length > 0 && (
        <section className="mb-10">
          <h2 className="text-xl font-bold">Ideas from friends</h2>
          <p className="mb-3 text-sm text-mute">Outfits your friends put together from your clothes. Save the ones you like.</p>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{groups.ideas.map(card)}</div>
        </section>
      )}

      {groups.waiting.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-xl font-bold text-rose">Picked out for you</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{groups.waiting.map(card)}</div>
        </section>
      )}

      <section className="mb-10">
        <h2 className="mb-3 text-xl font-bold">Your outfits</h2>
        {groups.mine.length ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{groups.mine.map(card)}</div>
        ) : (
          <Empty title="No outfits yet" body="Put pieces from your closet together on a board and save the looks you like." href="/outfits/edit" cta="Make an outfit" />
        )}
      </section>

      {groups.made.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-xl font-bold">
            {groups.made.every((x) => x.owner_id === groups.made[0].owner_id) ? `You made for ${personName(people[groups.made[0].owner_id] ?? partner)}` : "You made for others"}
          </h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{groups.made.map(card)}</div>
        </section>
      )}

      {groups.declined.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl font-bold text-mute">Passed on</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{groups.declined.map(card)}</div>
        </section>
      )}
    </>
  );
}

const STATUS: Record<Outfit["status"], string> = {
  saved: "", suggested: "Waiting for a reply", accepted: "Accepted", declined: "Passed", idea: "Idea sent",
};

function OutfitCard({ o, uid, items, urls, people, onRespond, onWore, onRemove }: {
  o: Outfit; uid: string; items: Record<string, Item>; urls: Record<string, string>; people: Record<string, Profile>;
  onRespond: (o: Outfit, s: "accepted" | "declined", reply: string) => void;
  onWore: (o: Outfit, undo?: boolean) => Promise<void>; onRemove: (o: Outfit) => void;
}) {
  const [reply, setReply] = useState("");
  const [more, setMore] = useState(false);
  const fromPartner = o.created_by !== uid;
  const forPartner = o.owner_id !== uid;
  const creator = people[o.created_by], wearer = people[o.owner_id];
  const missing = o.layout.filter((l) => !items[l.item_id]).length;
  const look = useRef<HTMLDivElement>(null);
  const hasLook = AVATAR_ENABLED && o.layout.some((l) => items[l.item_id]);

  return (
    <article className={`rounded-2xl bg-paper p-3 ${o.status === "suggested" && !forPartner ? "ring-2 ring-rose" : o.status === "idea" && !forPartner ? "ring-2 ring-cobalt/50" : ""}`}>
      {hasLook ? (
        /* avatar add-on */
        <div ref={look} className="stage grid aspect-[3/4] place-items-center rounded-2xl p-3">
          <AvatarView compact className="max-h-full w-full" items={o.layout.map((l) => items[l.item_id]).filter(Boolean)} urls={urls} pathOf={displayPath}
            options={(o.avatar ?? {}) as OutfitAvatarOptions} wearer={o.owner_id} />
        </div>
      ) : (
        <OutfitBoard layout={o.layout.filter((l) => items[l.item_id])} items={items} urls={urls} pathOf={displayPath} />
      )}
      <div className="px-1 pt-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-lg font-bold leading-tight">{o.title}</h3>
          {forPartner && STATUS[o.status] && (
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${o.status === "accepted" ? "bg-cobalt-soft text-cobalt" : "bg-chalk text-mute"}`}>{STATUS[o.status]}</span>
          )}
        </div>
        <p className="text-sm text-mute">
          {[o.occasion, o.planned_for && new Date(o.planned_for + "T00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })]
            .filter(Boolean).join(", ")}
          {fromPartner && !o.title.includes(personName(creator)) && <span className={o.status === "idea" ? "text-cobalt" : "text-rose"}>{o.occasion || o.planned_for ? ". " : ""}{o.status === "idea" ? "Idea from" : "From"} {personName(creator)}</span>}
          {forPartner && <>For {personName(wearer)}</>}
        </p>
        {(o.event || (o.people ?? []).length > 0) && (
          <p className="mt-1 text-sm">{o.event}{o.event && (o.people ?? []).length ? ", " : ""}{(o.people ?? []).length ? `with ${(o.people ?? []).join(", ")}` : ""}</p>
        )}
        {o.note && <p className="mt-2 rounded-lg bg-chalk/70 px-3 py-2 text-sm">“{o.note}”</p>}
        {o.reply && <p className="mt-2 rounded-lg bg-cobalt-soft/60 px-3 py-2 text-sm"><b>{forPartner ? personName(wearer) : "You"}:</b> {o.reply}</p>}
        {missing > 0 && <p className="mt-2 text-xs text-mute">{missing} piece{missing > 1 ? "s are" : " is"} no longer shared or was removed.</p>}

        <div className="mt-3 flex flex-wrap gap-2">
          {o.status === "idea" && !forPartner ? (
            <>
              <input className="field !py-1.5 text-sm" aria-label={`A thank-you to ${personName(creator).split(" ")[0]}`} name="reply" autoComplete="off" placeholder={`Say thanks to ${personName(creator).split(" ")[0]} (optional)…`} value={reply} onChange={(e) => setReply(e.target.value)} />
              <button className="btn btn-primary !py-1.5 text-sm" onClick={() => onRespond(o, "accepted", reply)}>Save to my outfits</button>
              <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => onRespond(o, "declined", reply)}>Not for me</button>
            </>
          ) : o.status === "suggested" && !forPartner ? (
            <>
              <input className="field !py-1.5 text-sm" aria-label={`A reply to ${personName(creator).split(" ")[0]}`} name="reply" autoComplete="off" placeholder={`Reply to ${personName(creator).split(" ")[0]} (optional)…`} value={reply} onChange={(e) => setReply(e.target.value)} />
              <button className="btn btn-rose !py-1.5 text-sm" onClick={() => onRespond(o, "accepted", reply)}>Love it, keep it</button>
              <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => onRespond(o, "declined", reply)}>Not this time</button>
            </>
          ) : (
            <>
              {!forPartner && <WoreButton o={o} uid={uid} items={items} onWore={onWore} />}
              {hasLook && <ShareLookButton target={look} title={o.title} subtitle={o.occasion} />}
              {/* Edit and Delete appear in the row itself (no pop-up menu that could slip off screen) */}
              {more ? (
                <>
                  {o.created_by === uid && <Link className="btn btn-ghost !py-1.5 text-sm" href={`/outfits/edit?id=${o.id}`}>Edit</Link>}
                  <button className="btn btn-ghost !py-1.5 text-sm !text-rose" onClick={() => onRemove(o)}>Delete</button>
                  <button className="btn btn-ghost ml-auto !px-3 !py-1.5 text-sm" onClick={() => setMore(false)} aria-label="Fewer options">✕</button>
                </>
              ) : (
                <button className="btn btn-ghost ml-auto !px-3 !py-1.5 text-sm" onClick={() => setMore(true)} aria-label="More options: edit or delete">•••</button>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}

/** "I wore this": shows when it's been counted today, with undo. */
function WoreButton({ o, uid, items, onWore }: { o: Outfit; uid: string; items: Record<string, Item>; onWore: (o: Outfit, undo?: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const mine = o.layout.map((l) => items[l.item_id]).filter((i) => i && i.owner_id === uid);
  const today = localDay();
  const worn = mine.length > 0 && mine.every((i) => i.last_worn === today);
  const go = async (undo: boolean) => { setBusy(true); await onWore(o, undo); setBusy(false); };
  if (!mine.length) return null;
  return worn ? (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-3 py-1.5 text-sm font-medium text-ok" role="status">✓ Worn today</span>
      <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => go(true)} disabled={busy}>{busy ? "…" : "Undo"}</button>
    </span>
  ) : (
    <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => go(false)} disabled={busy}>{busy ? "Saving…" : "I wore this"}</button>
  );
}
