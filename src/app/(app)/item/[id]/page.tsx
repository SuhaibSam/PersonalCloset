"use client";

import { BIN_DAYS, putInBin } from "@/lib/bin";
import { coloursFromName, swatch } from "@/lib/colourNames";
import { removePhotos, uploadPhoto } from "@/lib/photos";
import { Picker } from "@/components/Picker";
import { localDay, markWorn, unmarkWorn } from "@/lib/wear";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { ErrorNote, Panel, Spinner, SwitchRow } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { CATEGORIES, FORMALITY, SEASONS, categoryLabel } from "@/lib/constants";
import { supabase } from "@/lib/supabase";
import { displayPath, personName, type Item, type Profile } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { aiReadLabel, aiStatus } from "@/lib/ai";
import { makeStudioCutout, saveStudioCutout } from "@/lib/redrawItem";
import { ask } from "@/components/Ask";
import { markClean, markDirty, washes } from "@/lib/laundry";
import { detailsHint, itemFields } from "@/lib/itemFields";
import { dayLabel } from "@/lib/events";
import { dueLabel, repairDone, repairOf, type Repair } from "@/lib/repairs";
import { RepairSheet } from "@/components/RepairSheet";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { StyleItSheet } from "@/components/StyleIt";
import type { OutfitWear } from "@/lib/types";

export default function ItemPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const router = useRouter();
  const [item, setItem] = useState<Item | null | undefined>(undefined);
  const [owner, setOwner] = useState<Profile | null>(null);
  const [draft, setDraft] = useState<Item | null>(null);
  const [view, setView] = useState<"item" | "original" | "back">("item");
  const backRef = useRef<HTMLInputElement>(null);
  const [backBusy, setBackBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wearBusy, setWearBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [studioEnabled, setStudioEnabled] = useState(false);
  const labelRef = useRef<HTMLInputElement>(null);
  const [labelBusy, setLabelBusy] = useState(false);
  const [studio, setStudio] = useState<{ busy: boolean; step: string; preview?: string; blob?: Blob }>({ busy: false, step: "" });
  const [wears, setWears] = useState<OutfitWear[]>([]);
  const [repair, setRepair] = useState<Repair | null>(null);
  const [repairing, setRepairing] = useState(false);
  const [styling, setStyling] = useState(false);

  useEffect(() => {
    const db = supabase();
    db.from("items").select("*").eq("id", id).maybeSingle().then(async ({ data }) => {
      setItem(data ?? null);
      setDraft(data ?? null);
      if (data) {
        const { data: p } = await db.from("profiles").select("*").eq("id", data.owner_id).maybeSingle();
        setOwner(p ?? null);
        if (data.repair_since) repairOf(data.id).then(setRepair); // only its owner gets the details back
      }
    });
    aiStatus().then((a) => setStudioEnabled(a.enabled));
    // where it was worn (event memory): only your own memories come back
    db.from("outfit_wears").select("*").contains("item_ids", [id]).order("day", { ascending: false }).limit(12)
      .then(({ data }) => setWears((data ?? []) as OutfitWear[]));
  }, [id]);

  const urls = useSignedUrls([item ? displayPath(item) : null, item?.original_path, item?.image_path, item?.studio_path, item?.back_path]);
  // unsaved changes to the details (not the things that save straight away, like "I wore this")
  const EDITABLE = ["name", "category", "color", "seasons", "tags", "notes", "is_private", "favorite", "use_studio", "brand", "size", "material", "pattern", "formality", "care", "wash_after", "stored_at"] as const;
  const pick = (i: Item | null | undefined) => (i ? JSON.stringify(EDITABLE.map((k) => i[k] ?? null)) : "");
  const dirty = Boolean(item && draft && item.owner_id === session?.user.id && !saving && pick(item) !== pick(draft));
  useLeaveGuard(dirty);

  if (item === undefined) return <Spinner label="Loading…" />;
  if (!item || !draft) {
    return (
      <div className="space-y-3">
        <p className="text-mute">This item doesn't exist, or it isn't shared with you.</p>
        <Link href="/closet" className="btn btn-ghost">Back to your closet</Link>
      </div>
    );
  }

  // the details that make sense for this kind of piece (a watch has a case size, not a fabric);
  // anything already filled in stays visible
  const fields = itemFields(draft);
  const showSize = Boolean(fields.size || draft.size);
  const showPattern = fields.pattern || Boolean(draft.pattern);
  const showWash = fields.wash || draft.wash_after === true || Boolean(item.in_wash_since);

  const mine = item.owner_id === session?.user.id;
  const set = (patch: Partial<Item>) => { setDraft({ ...draft, ...patch }); setSaved(false); };

  async function save(patch?: Partial<Item>) {
    const next = { ...draft!, ...patch };
    setSaving(true); setError("");
    const { error } = await supabase().from("items").update({
      name: next.name, category: next.category, color: next.color, seasons: next.seasons,
      // a colour name we know decides the dot everywhere; otherwise keep the colour from the photo
      color_hex: coloursFromName(next.color)?.[0] ?? next.color_hex,
      tags: next.tags, notes: next.notes, is_private: next.is_private, favorite: next.favorite, use_studio: next.use_studio,
      brand: next.brand?.trim() || null, size: next.size?.trim() || null, material: next.material?.trim() || null,
      pattern: next.pattern?.trim() || null, formality: next.formality || null, care: next.care?.trim() || null,
      wash_after: next.wash_after ?? null,
      stored_at: next.stored_at ?? null,
    }).eq("id", item!.id);
    setSaving(false);
    if (error) return setError(error.message);
    setItem(next); setDraft(next); setSaved(true);
  }

  async function scanLabel(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !session) return;
    setLabelBusy(true); setError("");
    try {
      const { loadPhoto, toBlob } = await import("@/lib/vision/process");
      const info = await aiReadLabel(await toBlob(await loadPhoto(file, 1600), "image/jpeg", 0.9), session.access_token);
      if (![info.brand, info.size, info.material, info.care].some(Boolean)) setError("Couldn't read that label. Try a closer, sharper photo.");
      set({
        brand: info.brand || draft!.brand, size: info.size || draft!.size, material: info.material || draft!.material,
        care: [info.care, info.made_in && `Made in ${info.made_in}`].filter(Boolean).join(". ") || draft!.care,
      });
    } catch (err: any) {
      setError(err?.message ?? String(err));
    } finally {
      setLabelBusy(false);
    }
  }

  async function addBack(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !session) return;
    setBackBusy(true); setError("");
    try {
      const { makeBackCutout } = await import("@/lib/vision/process");
      const back = await makeBackCutout(file, {
        description: item!.ai_description || [item!.name, item!.color, item!.pattern, item!.material].filter(Boolean).join(", "),
        color: item!.color ?? "", category: item!.category,
      }, studioEnabled ? session.access_token : undefined);
      const ext = back.cutout.type === "image/webp" ? "webp" : "png";
      const stamp = Date.now();
      const back_path = `${item!.owner_id}/items/${item!.id}-back-${stamp}.${ext}`;
      const up = await uploadPhoto(back_path, back.cutout);
      if (up.error) throw up.error;
      const back_original_path = `${item!.owner_id}/originals/${item!.id}-back-${stamp}.jpg`;
      const up2 = await uploadPhoto(back_original_path, back.original);
      const old = [item!.back_path, item!.back_original_path].filter(Boolean) as string[];
      const patch = { back_path, back_original_path: up2.error ? null : back_original_path };
      const { error } = await supabase().from("items").update(patch).eq("id", item!.id);
      if (error) throw error;
      if (old.length) await removePhotos(old);
      URL.revokeObjectURL(back.url);
      setItem({ ...item!, ...patch });
      setDraft({ ...draft!, ...patch });
      setView("back");
    } catch (err: any) {
      setError(`Back not added: ${err?.message ?? err}`);
    } finally {
      setBackBusy(false);
    }
  }

  async function reloadWear() {
    const { data } = await supabase().from("items").select("wear_count, last_worn, prev_worn, in_wash_since").eq("id", item!.id).single();
    if (data) { setItem((i) => (i ? { ...i, ...data } : i)); setDraft((d) => (d ? { ...d, ...data } : d)); }
  }

  async function wore(undo = false) {
    setWearBusy(true);
    try { await (undo ? unmarkWorn([item!.id]) : markWorn([item!.id])); await reloadWear(); }
    catch (e) { setError((e as Error).message); }
    finally { setWearBusy(false); }
  }

  /** Fix the count by hand (e.g. after tapping "I wore this" too often). */
  async function setWearCount(n: number) {
    const wear_count = Math.max(0, n);
    setWearBusy(true);
    const { error } = await supabase().from("items").update({ wear_count, ...(wear_count === 0 ? { last_worn: null } : {}) }).eq("id", item!.id);
    if (error) setError(error.message); else await reloadWear();
    setWearBusy(false);
  }

  async function remove() {
    if (!(await ask(`Delete “${item!.name}”? It goes to Recently deleted, where you can bring it back for ${BIN_DAYS} days.`, { yes: "Delete", danger: true }))) return;
    const { error, binned } = await putInBin("item", [item!.id]);
    if (error) return setError(error);
    // (before the bin existed it was deleted outright: then its photos go too)
    if (!binned) await removePhotos([item!.image_path, item!.original_path, item!.studio_path, item!.back_path, item!.back_original_path]);
    router.replace("/closet");
  }

  async function makeStudio() {
    setStudio({ busy: true, step: "Making a studio photo… this takes up to a minute" });
    setError("");
    try {
      const cut = await makeStudioCutout(item!, session!.access_token);
      setStudio({ busy: false, step: "", preview: URL.createObjectURL(cut), blob: cut });
    } catch (e: any) {
      setStudio({ busy: false, step: "" });
      setError(e?.message ?? String(e));
    }
  }

  async function keepStudio() {
    if (!studio.blob) return;
    try {
      const next = await saveStudioCutout(item!, studio.blob);
      setItem(next); setDraft({ ...draft!, studio_path: next.studio_path, use_studio: true });
      URL.revokeObjectURL(studio.preview!);
      setStudio({ busy: false, step: "" });
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  }

  const mainUrl = view === "original" && item.original_path ? urls[item.original_path]
    : view === "back" && item.back_path ? urls[item.back_path]
    : studio.preview ?? urls[displayPath(item)];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div>
        <div className="stage relative aspect-square overflow-hidden rounded-2xl">
          {mainUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={mainUrl} alt={item.name} className={view === "original" ? "h-full w-full object-contain" : "garment h-full w-full object-contain p-6"} />
          ) : <div className="h-full w-full animate-pulse" />}
          {studio.preview && <span className="absolute left-3 top-3 rounded-full bg-ink px-3 py-1 text-xs text-on-ink">Studio preview</span>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {(item.original_path || item.back_path) && (
            <button className="chip" aria-pressed={view === "item"} onClick={() => setView("item")}>Front</button>
          )}
          {item.back_path && (
            <button className="chip" aria-pressed={view === "back"} onClick={() => setView("back")}>Back</button>
          )}
          {item.original_path && (
            <button className="chip" aria-pressed={view === "original"} onClick={() => setView("original")}>Original photo</button>
          )}
          {mine && item.studio_path && !studio.preview && view === "item" && (
            <>
              <button className="chip" aria-pressed={!draft.use_studio} onClick={() => save({ use_studio: false })}>Clean look</button>
              <button className="chip" aria-pressed={draft.use_studio} onClick={() => save({ use_studio: true })}>Studio look</button>
            </>
          )}
        </div>

        {mine && (
          <div className="mt-4 rounded-2xl bg-paper px-4">
            <input ref={backRef} type="file" accept="image/*" className="hidden" onChange={addBack} />
            {studioEnabled && (
              <div className="flex items-center gap-3 py-3.5">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Studio look</span>
                  <span className="block text-sm text-mute">{studio.busy ? studio.step : "A clean AI product photo, about 0.15 AED. Your photo is kept."}</span>
                </span>
                {studio.busy ? <Spinner /> : studio.preview ? (
                  <span className="flex shrink-0 gap-2">
                    <button className="btn btn-primary !py-1.5 text-sm" onClick={keepStudio}>Use it</button>
                    <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => { URL.revokeObjectURL(studio.preview!); setStudio({ busy: false, step: "" }); }}>Discard</button>
                  </span>
                ) : (
                  <button className="btn btn-ghost shrink-0 !py-1.5 text-sm" onClick={makeStudio}>{item.studio_path ? "Redo" : "Make"}</button>
                )}
              </div>
            )}
            <div className={`flex items-center gap-3 py-3.5 ${studioEnabled ? "border-t border-line/70" : ""}`}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Back side</span>
                <span className="block text-sm text-mute">{item.back_path ? "Added. Tap Back above to see it." : "For prints or details on the back."}</span>
              </span>
              <button type="button" className="btn btn-ghost shrink-0 !py-1.5 text-sm" disabled={backBusy} onClick={() => backRef.current?.click()}>
                {backBusy ? "Adding…" : item.back_path ? "Replace" : "Add"}
              </button>
            </div>
          </div>
        )}
      </div>

      <div>
        {!mine && owner && (
          <Link href={`/u/${owner.username}`} className="btn btn-ghost btn-sm mb-3">← {personName(owner)}'s closet</Link>
        )}
        {mine ? (
          <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
            <textarea rows={1} className="w-full resize-none bg-transparent font-display text-3xl font-bold leading-tight outline-none [field-sizing:content] focus:underline" value={draft.name}
              onChange={(e) => set({ name: e.target.value.replace(/\n/g, " ") })} aria-label="Name" />

            {/* wearing it: the thing you do most here */}
            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper p-3">
              {item.last_worn === localDay() ? (
                <>
                  <span className="inline-flex items-center rounded-full bg-ok-soft px-3 py-2 text-sm font-medium text-ok" role="status">✓ Worn today</span>
                  <button type="button" className="btn btn-ghost !py-1.5 text-sm" onClick={() => wore(true)} disabled={wearBusy}>Undo</button>
                </>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => wore()} disabled={wearBusy}>{wearBusy ? "Saving…" : "I wore this today"}</button>
              )}
              <span className="ml-auto flex items-center gap-2 text-sm text-mute">
                <span className="inline-flex items-center rounded-full shadow-[inset_0_0_0_1px_var(--color-line)]">
                  <button type="button" className="h-8 w-8 rounded-full text-ink disabled:opacity-40" aria-label="One less" disabled={wearBusy || item.wear_count <= 0} onClick={() => setWearCount(item.wear_count - 1)}>−</button>
                  <span className="min-w-6 text-center font-semibold tabular-nums text-ink">{item.wear_count}</span>
                  <button type="button" className="h-8 w-8 rounded-full text-ink disabled:opacity-40" aria-label="One more" disabled={wearBusy} onClick={() => setWearCount(item.wear_count + 1)}>+</button>
                </span>
                worn
              </span>
              {item.last_worn && item.last_worn !== localDay() && (
                <p className="w-full text-xs text-mute">Last worn {new Date(item.last_worn + "T00:00").toLocaleDateString()}</p>
              )}
              {item.in_wash_since ? (
                <div className="flex w-full flex-wrap items-center gap-2 rounded-xl bg-info-soft px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">In the wash since {item.in_wash_since === localDay() ? "today" : dayLabel(item.in_wash_since)}. Outfit ideas skip it until it&apos;s clean.</span>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={wearBusy}
                    onClick={async () => { setWearBusy(true); try { await markClean([item.id]); await reloadWear(); } catch (e) { setError((e as Error).message); } setWearBusy(false); }}>It&apos;s clean</button>
                </div>
              ) : washes(item) && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={wearBusy}
                  onClick={async () => { setWearBusy(true); try { await markDirty([item.id], localDay()); await reloadWear(); } catch (e) { setError((e as Error).message); } setWearBusy(false); }}>Put in the wash</button>
              )}
              {item.repair_since ? (
                <div className="flex w-full flex-wrap items-center gap-2 rounded-xl bg-warn-soft px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <b className="font-semibold">{repair?.at_shop ? `At ${repair.shop || "the tailor"}` : "Needs fixing"}</b>
                    {repair?.what ? `: ${repair.what}` : ""}.{" "}
                    {(() => { const d = dueLabel(repair?.due ?? null, localDay()); return d ? <span className={d.late ? "font-semibold text-err" : ""}>{d.text}. </span> : null; })()}
                    Outfit ideas skip it until it&apos;s fixed.
                  </span>
                  <span className="flex gap-2">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRepairing(true)}>Edit</button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={wearBusy}
                      onClick={async () => {
                        setWearBusy(true);
                        try { await repairDone(item); setRepair(null); setItem({ ...item, repair_since: null }); setDraft((d) => d && { ...d, repair_since: null }); }
                        catch (e) { setError((e as Error).message); }
                        setWearBusy(false);
                      }}>It&apos;s fixed</button>
                  </span>
                </div>
              ) : (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRepairing(true)}>Needs fixing</button>
              )}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStyling(true)}>Style it 5 ways</button>
              <Link href={`/add?like=${item.id}`} className="btn btn-ghost btn-sm">Add another colour</Link>
              {repairing && (
                <RepairSheet item={item} repair={repair} onClose={() => setRepairing(false)}
                  onSaved={(rp, since) => { setRepair(rp); setItem({ ...item, repair_since: since }); setDraft((d) => d && { ...d, repair_since: since }); }} />
              )}
              {styling && <StyleItSheet piece={item} onClose={() => setStyling(false)} />}
            </div>

            {wears.length > 0 && (
              <div className="rounded-2xl bg-paper px-4">
                <Panel title="Worn to" hint={`${wears.length === 12 ? "The last 12 times" : wears.length === 1 ? "Once" : `${wears.length} times`} you wore it in an outfit.`}>
                  <ul className="space-y-2 text-sm">
                    {wears.map((w) => (
                      <li key={w.id}>
                        <b>{w.event || w.title || "An outfit"}</b>, {dayLabel(w.day)}
                        {w.people.length > 0 && <span className="text-mute"> with {w.people.join(", ")}</span>}
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Category</span>
                <Picker label="Category" value={draft.category} onChange={(v) => set({ category: v })}
                  options={CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Colour</span>
                <div className="flex items-center gap-2">
                  <span className="h-6 w-6 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-2 dark:ring-white/45" style={{ background: swatch(draft) ?? "#ccc" }} title={draft.color ?? ""} aria-hidden="true" />
                  <input className="field" value={draft.color ?? ""} onChange={(e) => set({ color: e.target.value })} />
                </div>
              </label>
            </div>
            <div className={showSize ? "grid grid-cols-[1fr_8rem] gap-3" : ""}>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Brand</span>
                <input className="field" placeholder="Optional…" value={draft.brand ?? ""} onChange={(e) => set({ brand: e.target.value })} />
              </label>
              {showSize && (
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">{fields.size?.label ?? "Size"}</span>
                  <input className="field" placeholder={fields.size?.placeholder ? `${fields.size.placeholder}…` : ""} value={draft.size ?? ""} onChange={(e) => set({ size: e.target.value })} />
                </label>
              )}
            </div>

            <div className="rounded-2xl bg-paper px-4">
              <SwitchRow title="Favourite" checked={draft.favorite} onChange={(v) => set({ favorite: v })} />
              <div className="border-t border-line/70">
                <SwitchRow title="Only me" hint="Hidden from friends and your partner." checked={draft.is_private} onChange={(v) => set({ is_private: v })} />
              </div>
              <div className="border-t border-line/70">
                <SwitchRow title="In storage" hint="Put away for the season. Outfit ideas skip it until you bring it out."
                  checked={Boolean(draft.stored_at)} onChange={(v) => set({ stored_at: v ? new Date().toLocaleDateString("en-CA") : null })} />
              </div>
              {showWash && (
                <div className="border-t border-line/70">
                  <SwitchRow title="Goes in the wash after wearing" hint="Then outfit ideas skip it until you mark it clean."
                    checked={washes(draft)} onChange={(v) => set({ wash_after: v })} />
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-paper px-4">
              <Panel title="More details" hint={detailsHint(fields, { pattern: showPattern })}>
                <div className="space-y-4">
                  {studioEnabled && fields.scan && (
                    <div>
                      <input ref={labelRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={scanLabel} />
                      <button type="button" className="btn btn-ghost btn-sm" disabled={labelBusy} onClick={() => labelRef.current?.click()}>
                        {labelBusy ? "Reading label…" : fields.scan}
                      </button>
                    </div>
                  )}
                  <div className={showPattern ? "grid grid-cols-2 gap-3" : ""}>
                    <label className="block">
                      <span className="mb-1 block text-sm font-medium">{fields.material.label}</span>
                      <input className="field" placeholder={`${fields.material.placeholder}…`} value={draft.material ?? ""} onChange={(e) => set({ material: e.target.value })} />
                    </label>
                    {showPattern && (
                      <label className="block">
                        <span className="mb-1 block text-sm font-medium">Pattern</span>
                        <input className="field" placeholder="Striped…" value={draft.pattern ?? ""} onChange={(e) => set({ pattern: e.target.value })} />
                      </label>
                    )}
                  </div>
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">Style</span>
                    <Picker label="Style" value={draft.formality ?? ""} onChange={(v) => set({ formality: v || null })}
                      options={[{ value: "", label: "Not set" }, ...FORMALITY.map((f) => ({ value: f, label: f[0].toUpperCase() + f.slice(1) }))]} />
                  </label>
                  <div>
                    <span className="mb-1 block text-sm font-medium">Seasons</span>
                    <div className="flex flex-wrap gap-1.5">
                      {SEASONS.map((x) => (
                        <button key={x} type="button" className="chip capitalize" aria-pressed={draft.seasons.includes(x)}
                          onClick={() => set({ seasons: draft.seasons.includes(x) ? draft.seasons.filter((y) => y !== x) : [...draft.seasons, x] })}>{x}</button>
                      ))}
                    </div>
                  </div>
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">Tags</span>
                    <input className="field" placeholder="work, linen, gift from mum…" value={draft.tags.join(", ")}
                      onChange={(e) => set({ tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">Care</span>
                    <input className="field" placeholder={`${fields.care.replace(/[.…]$/, "")}…`} value={draft.care ?? ""} onChange={(e) => set({ care: e.target.value })} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">Notes</span>
                    <textarea className="field min-h-20" value={draft.notes} onChange={(e) => set({ notes: e.target.value })} placeholder={`${fields.notes.replace(/[.…]$/, "")}…`} />
                  </label>
                </div>
              </Panel>
            </div>

            <ErrorNote>{error}</ErrorNote>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
              {saved && <span className="text-sm text-mute">Saved</span>}
              <button type="button" className="btn btn-danger ml-auto" onClick={remove}>Remove from closet</button>
            </div>
          </form>
        ) : (
          <div>
            <h1 className="text-3xl font-bold">{item.name}</h1>
            {item.brand && <p className="mt-1 text-lg font-medium">{item.brand}</p>}
            <p className="mt-2 capitalize text-mute">{[categoryLabel(item.category), item.color, item.seasons.join(" / ")].filter(Boolean).join(", ")}</p>
            {item.tags.length > 0 && <p className="mt-3 flex flex-wrap gap-1.5">{item.tags.map((t) => <span key={t} className="chip">{t}</span>)}</p>}
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {([[itemFields(item).size?.label ?? "Size", item.size], [itemFields(item).material.label, item.material], ["Pattern", item.pattern], ["Style", item.formality], ["Care", item.care]] as const)
                .filter(([, v]) => v).map(([k, v]) => (<Fragment key={k}><dt className="text-mute">{k}</dt><dd>{v}</dd></Fragment>))}
            </dl>
            {item.notes && <p className="mt-4 whitespace-pre-wrap">{item.notes}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
