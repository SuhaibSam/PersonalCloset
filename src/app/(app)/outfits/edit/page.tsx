"use client";

import { DatePicker } from "@/components/Picker";
import { EventFields, RepeatWarning } from "@/components/EventFields";
import { knownPeople, myWears, repeats } from "@/lib/events";
import { localDay } from "@/lib/wear";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { ClosetBrowser } from "@/components/ClosetBrowser";
import { FinishLook } from "@/components/FinishLook";
import { StylePicker } from "@/components/HijabStyleSheet";
import { isHijab, suggestStyle, type HijabStyle } from "@/lib/hijabSuggest";
import { myStyles, outfitStyles, setOutfitStyle } from "@/lib/hijabStyles";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { OutfitBoard, slotFor } from "@/components/OutfitBoard";
import { ErrorNote, Panel, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { tell } from "@/lib/notify";
import { displayPath, personName, type Item, type LayoutEntry, type Outfit, type OutfitWear, type Profile } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { AVATAR_ENABLED, AvatarView, type OutfitAvatarOptions } from "@/features/avatar"; // avatar add-on

function Editor() {
  const params = useSearchParams();
  const { session, profile, partner } = useAuth();
  const uid = session!.user.id;
  const outfitId = params.get("id");
  const [wearer, setWearer] = useState<Profile | null>(null);
  const [theirs, setTheirs] = useState<Item[]>([]);
  const [mine, setMine] = useState<Item[]>([]);
  const [source, setSource] = useState<"theirs" | "mine">("theirs");
  const [layout, setLayout] = useState<LayoutEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [meta, setMeta] = useState({ title: "", occasion: "", planned_for: "", note: "", event: "", people: [] as string[] });
  const [wears, setWears] = useState<OutfitWear[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // avatar add-on: show the outfit as a "look" on an invisible mannequin, or the free-arrange board
  const [view, setView] = useState<"avatar" | "board">(AVATAR_ENABLED ? "avatar" : "board");
  const [avatarOpts, setAvatarOpts] = useState<OutfitAvatarOptions>({});
  const [finishing, setFinishing] = useState(false);
  // hijab styles: which of your styles goes with this outfit (your own outfits only)
  const [styles, setStyles] = useState<HijabStyle[]>([]);
  const [styleId, setStyleId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [styleUse, setStyleUse] = useState<Map<string, string>>(new Map());
  // unsaved changes: what the outfit looked like when it opened, to compare against
  const [baseline, setBaseline] = useState<string | null>(null);
  const [styleTouched, setStyleTouched] = useState(false);
  const snapshot = JSON.stringify({ layout: layout.map((l) => l.item_id), meta });
  useEffect(() => { if (!loading && baseline === null) setBaseline(snapshot); }, [loading, baseline, snapshot]);
  const dirty = !saving && baseline !== null && (snapshot !== baseline || styleTouched);
  const guard = useLeaveGuard(dirty);
  const pickStyle = (id: string | null) => { setStyleId(id); setStyleTouched(true); };

  useEffect(() => {
    (async () => {
      const db = supabase();
      let forId = params.get("for") || uid;
      if (outfitId) {
        const { data: o } = await db.from("outfits").select("*").eq("id", outfitId).maybeSingle<Outfit>();
        if (o) {
          forId = o.owner_id;
          setLayout(o.layout ?? []);
          setMeta({ title: o.title, occasion: o.occasion, planned_for: o.planned_for ?? "", note: o.note, event: o.event ?? "", people: o.people ?? [] });
          if (o.avatar) setAvatarOpts(o.avatar as OutfitAvatarOptions);
        }
      }
      if (forId === uid) {
        // your styles, the one linked to this outfit, and when each was last planned (to give them all a turn)
        myStyles().then(async (list) => {
          setStyles(list);
          if (!list.length) return;
          const links = await outfitStyles();
          if (outfitId) setStyleId(links.get(outfitId) ?? null);
          const { data: os } = await db.from("outfits").select("id, planned_for, created_at").in("id", [...links.keys()]);
          const last = new Map<string, string>();
          for (const o of os ?? []) {
            const sid = links.get(o.id as string)!, day = ((o.planned_for as string | null) ?? (o.created_at as string)).slice(0, 10);
            if (!last.has(sid) || last.get(sid)! < day) last.set(sid, day);
          }
          setStyleUse(last);
        }).catch(() => undefined); // no styles table yet: no styles
      }
      const { data: p } = await db.from("profiles").select("*").eq("id", forId).maybeSingle<Profile>();
      setWearer(p ?? null);
      const { data: a } = await db.from("items").select("*").eq("owner_id", forId).order("created_at", { ascending: false });
      setTheirs(a ?? []);
      if (forId !== uid) {
        const { data: b } = await db.from("items").select("*").eq("owner_id", uid).order("created_at", { ascending: false });
        setMine(b ?? []);
      }
      if (forId === uid) setWears(await myWears().catch(() => []));
      setLoading(false);
    })();
  }, [params, outfitId, uid]);

  const all = useMemo(() => Object.fromEntries([...theirs, ...mine].map((i) => [i.id, i])), [theirs, mine]);
  const repeated = useMemo(() => repeats(layout.map((l) => l.item_id), all, meta.event, meta.people, wears, outfitId ?? undefined, localDay()),
    [layout, all, meta.event, meta.people, wears, outfitId]);
  const urls = useSignedUrls(layout.map((l) => (all[l.item_id] ? displayPath(all[l.item_id]) : null)));
  const styleUrls = useSignedUrls(picking ? styles.map((x) => x.photo_path) : []);
  const selectedIds = useMemo(() => new Set(layout.map((l) => l.item_id)), [layout]);

  if (loading) return <Spinner label="Opening the outfit board…" />;
  if (!wearer) return <p className="text-mute">You can only make outfits for yourself, your partner or a friend.</p>;

  const forPartner = wearer.id !== uid; // made for someone else (partner or friend)
  // a friend (not your partner) gets an "idea": made from their shared clothes, no date
  const idea = forPartner && partner?.id !== wearer.id;
  const first = personName(wearer).split(" ")[0];
  if (idea && !outfitId && (wearer.friend_ideas === false || wearer.share_with_friends === false)) {
    return <p className="text-mute">{first} isn&apos;t taking outfit ideas right now.</p>;
  }

  const toggle = (item: Item) => {
    if (selectedIds.has(item.id)) {
      setLayout(layout.filter((l) => l.item_id !== item.id));
      if (selected === item.id) setSelected(null);
    } else {
      setLayout([...layout, slotFor(item.category, layout, item.id)]);
      setSelected(item.id);
    }
  };
  const sel = layout.find((l) => l.item_id === selected);
  const patchSel = (p: Partial<LayoutEntry>) => setLayout(layout.map((l) => (l.item_id === selected ? { ...l, ...p } : l)));

  async function save() {
    if (!layout.length) return setError("Add at least one piece to the board.");
    setSaving(true); setError("");
    const db = supabase();
    const row = {
      ...meta,
      title: meta.title.trim() || (idea ? `An idea from ${personName(profile)}` : forPartner ? `An outfit from ${personName(profile)}` : "Untitled outfit"),
      planned_for: idea ? null : meta.planned_for || null,
      layout,
      ...(AVATAR_ENABLED ? { avatar: avatarOpts } : {}),
      status: idea ? "idea" : forPartner ? "suggested" : "saved",
      reply: "",
    };
    const res = outfitId
      ? await db.from("outfits").update(row).eq("id", outfitId)
      : await db.from("outfits").insert({ ...row, owner_id: wearer!.id, created_by: uid }).select("id").single();
    if (!res.error && !forPartner && styles.length) {
      const id = outfitId ?? (res.data as { id?: string } | null)?.id;
      if (id) await setOutfitStyle(id, styleId).catch(() => undefined); // the outfit is saved either way
    }
    setSaving(false);
    if (!res.error && forPartner) {
      const id = outfitId ?? (res.data as { id?: string } | null)?.id;
      if (id) tell(idea ? "friend_idea" : "outfit_for_you", id); // a notification on their phone
    }
    if (res.error) return setError(res.error.message.includes("row-level security") ? `${first} isn't taking outfit ideas right now, or you're no longer friends.` : res.error.message);
    guard.go("/outfits");
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div>
        <h1 className="mb-4 text-3xl font-bold">{idea ? `An outfit idea for ${first}` : forPartner ? `An outfit for ${first}` : "New outfit"}</h1>
        {idea && <p className="-mt-2 mb-4 text-sm text-mute">Put together a look from {first}&apos;s shared clothes. They can save it to their outfits.</p>}
        {AVATAR_ENABLED && (
          <div className="mx-auto mb-3 flex max-w-md gap-2">
            <button type="button" className="chip" aria-pressed={view === "avatar"} onClick={() => setView("avatar")}>Look</button>
            <button type="button" className="chip" aria-pressed={view === "board"} onClick={() => setView("board")}>Board</button>
          </div>
        )}
        {AVATAR_ENABLED && view === "avatar" ? (
          layout.length ? (
            <div className="stage mx-auto max-w-md rounded-2xl border border-line p-3">
              <AvatarView items={layout.map((l) => all[l.item_id]).filter(Boolean)} urls={urls} pathOf={displayPath} wearer={wearer?.id}
                options={avatarOpts} onOptions={setAvatarOpts} />
            </div>
          ) : (
            <div className="stage mx-auto grid aspect-[3/4] max-w-md place-items-center rounded-2xl border border-line p-6 text-center text-sm text-mute">
              Pick clothes from the list to build the look.
            </div>
          )
        ) : (
          <OutfitBoard
            layout={layout} items={all} urls={urls} pathOf={displayPath}
            editable selected={selected} onSelect={setSelected} onChange={setLayout}
            className="mx-auto max-w-md border border-line"
          />
        )}
        <div className="mx-auto mt-3 flex min-h-11 max-w-md flex-wrap items-center gap-3">
          {sel && view === "board" ? (
            <>
              <label className="flex flex-1 items-center gap-2 text-sm">
                Size
                <input type="range" min={8} max={90} value={sel.w} onChange={(e) => patchSel({ w: Number(e.target.value) })} className="flex-1" />
              </label>
              <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => patchSel({ z: Math.max(...layout.map((l) => l.z)) + 1 })}>Bring to front</button>
              <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => toggle(all[sel.item_id])}>Take off</button>
            </>
          ) : (
            <p className="text-sm text-mute">{layout.length ? (view === "avatar" ? "Tap a piece in the list again to take it off." : "Drag pieces to arrange them. Tap one to resize it.") : "Tap clothes in the list to add them."}</p>
          )}
        </div>

        <div className="mx-auto mt-5 max-w-md space-y-3">
          <input className="field" placeholder="Name it, e.g. Friday dinner…" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} aria-label="Outfit name" />
          <div className={`grid gap-3 ${idea ? "grid-cols-1" : "grid-cols-2"}`}>
            <input className="field" placeholder="Occasion…" value={meta.occasion} onChange={(e) => setMeta({ ...meta, occasion: e.target.value })} aria-label="Occasion" />
            {!idea && <DatePicker label="When to wear it" placeholder="Date (optional)" value={meta.planned_for} onChange={(v) => setMeta({ ...meta, planned_for: v })} />}
          </div>
          {!forPartner && (
            <div className="rounded-2xl bg-paper px-4">
              <Panel title="Event (optional)" hint="What it's for and who'll be there. HangTag warns you about repeats." open={Boolean(meta.event || meta.people.length)}>
                <EventFields event={meta.event} people={meta.people} known={knownPeople(wears)}
                  onEvent={(v) => setMeta({ ...meta, event: v })} onPeople={(v) => setMeta({ ...meta, people: v })} />
              </Panel>
            </div>
          )}
          {layout.length >= 2 && (
            <button className="btn btn-ghost w-full justify-center" onClick={() => setFinishing(true)}>Finish the look</button>
          )}
          {finishing && (
            <FinishLook outfit={layout.map((l) => all[l.item_id]).filter(Boolean)} pool={source === "mine" && forPartner ? mine : theirs}
              onClose={() => setFinishing(false)}
              onAdd={(item) => { if (!selectedIds.has(item.id)) toggle(item); }} />
          )}
          {!forPartner && styles.length > 0 && (() => {
            const pieces = layout.map((l) => all[l.item_id]).filter(Boolean);
            if (!pieces.some(isHijab) && !styleId) return null;
            const chosen = styles.find((s) => s.id === styleId) ?? null;
            const tip = suggestStyle(styles, pieces, styleUse);
            return (
              <div className="flex items-center gap-3 rounded-2xl bg-paper px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">Hijab style</p>
                  <p className="truncate text-sm text-mute">{chosen ? chosen.name : tip ? `Suggested: ${tip.name}` : "None yet"}</p>
                </div>
                {!chosen && tip && <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => pickStyle(tip.id)}>Use it</button>}
                <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => setPicking(true)}>{chosen ? "Change" : "Pick"}</button>
              </div>
            );
          })()}
          {picking && (
            <StylePicker styles={styles} urls={styleUrls} current={styleId}
              suggested={suggestStyle(styles, layout.map((l) => all[l.item_id]).filter(Boolean), styleUse)?.id ?? null}
              onPick={pickStyle} onClose={() => setPicking(false)} />
          )}
          {!forPartner && <RepeatWarning repeats={repeated} />}
          {(() => {
            const washing = layout.map((l) => all[l.item_id]).filter((i) => i?.in_wash_since);
            const away = layout.map((l) => all[l.item_id]).filter((i) => i?.stored_at);
            const fixing = layout.map((l) => all[l.item_id]).filter((i) => i?.repair_since);
            return (washing.length > 0 || away.length > 0 || fixing.length > 0) && (
              <p className="rounded-2xl bg-info-soft px-4 py-3 text-sm">
                {washing.length > 0 && `${washing.map((i) => i.name).join(" and ")} ${washing.length === 1 ? "is" : "are"} in the wash right now. `}
                {away.length > 0 && `${away.map((i) => i.name).join(" and ")} ${away.length === 1 ? "is" : "are"} in storage. `}
                {fixing.length > 0 && `${fixing.map((i) => i.name).join(" and ")} ${fixing.length === 1 ? "is" : "are"} being fixed.`}
              </p>
            );
          })()}
          <textarea className="field min-h-20" placeholder={forPartner ? `A note for ${first}…` : "Notes…"} value={meta.note} onChange={(e) => setMeta({ ...meta, note: e.target.value })} aria-label="Note" />
          <ErrorNote>{error}</ErrorNote>
          <button className={`btn w-full !py-3 ${forPartner && !idea ? "btn-rose" : "btn-primary"}`} onClick={save} disabled={saving}>
            {saving ? "Saving…" : idea ? `Send the idea to ${first}` : forPartner ? `Send to ${first}` : "Save outfit"}
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-paper p-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        {forPartner && !idea && (
          <div className="mb-4 flex gap-2">
            <button className="chip" aria-pressed={source === "theirs"} onClick={() => setSource("theirs")}>{first}'s closet</button>
            <button className="chip" aria-pressed={source === "mine"} onClick={() => setSource("mine")}>Your closet</button>
          </div>
        )}
        {(source === "theirs" ? theirs : mine).length === 0 ? (
          <p className="py-8 text-center text-sm text-mute">
            {source === "theirs" && forPartner ? `${first} hasn't added any shared clothes yet.` : "No clothes here yet. Add some first."}
          </p>
        ) : (
          <ClosetBrowser items={source === "theirs" ? theirs : mine} onPick={toggle} selectedIds={selectedIds} dense />
        )}
      </div>
    </div>
  );
}

export default function OutfitEditPage() {
  return <Suspense fallback={<Spinner />}><Editor /></Suspense>;
}
