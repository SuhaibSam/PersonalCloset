"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { ErrorNote, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { BUCKET, CATEGORIES, FORMALITY, SEASONS, categoryLabel } from "@/lib/constants";
import { forgetUrl, supabase } from "@/lib/supabase";
import { displayPath, personName, type Item, type Profile } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { aiReadLabel, aiRedraw, aiStatus } from "@/lib/ai";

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
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [studioEnabled, setStudioEnabled] = useState(false);
  const labelRef = useRef<HTMLInputElement>(null);
  const [labelBusy, setLabelBusy] = useState(false);
  const [studio, setStudio] = useState<{ busy: boolean; step: string; preview?: string; blob?: Blob }>({ busy: false, step: "" });

  useEffect(() => {
    const db = supabase();
    db.from("items").select("*").eq("id", id).maybeSingle().then(async ({ data }) => {
      setItem(data ?? null);
      setDraft(data ?? null);
      if (data) {
        const { data: p } = await db.from("profiles").select("*").eq("id", data.owner_id).maybeSingle();
        setOwner(p ?? null);
      }
    });
    aiStatus().then((a) => setStudioEnabled(a.enabled));
  }, [id]);

  const urls = useSignedUrls([item ? displayPath(item) : null, item?.original_path, item?.image_path, item?.studio_path, item?.back_path]);

  if (item === undefined) return <Spinner label="Loading…" />;
  if (!item || !draft) {
    return <p className="text-mute">This item doesn't exist, or it isn't shared with you. <Link href="/closet" className="text-cobalt underline">Back to your closet</Link></p>;
  }

  const mine = item.owner_id === session?.user.id;
  const set = (patch: Partial<Item>) => { setDraft({ ...draft, ...patch }); setSaved(false); };

  async function save(patch?: Partial<Item>) {
    const next = { ...draft!, ...patch };
    setSaving(true); setError("");
    const { error } = await supabase().from("items").update({
      name: next.name, category: next.category, color: next.color, seasons: next.seasons,
      tags: next.tags, notes: next.notes, is_private: next.is_private, favorite: next.favorite, use_studio: next.use_studio,
      brand: next.brand?.trim() || null, size: next.size?.trim() || null, material: next.material?.trim() || null,
      pattern: next.pattern?.trim() || null, formality: next.formality || null, care: next.care?.trim() || null,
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
      const db = supabase().storage.from(BUCKET);
      const ext = back.cutout.type === "image/webp" ? "webp" : "png";
      const stamp = Date.now();
      const back_path = `${item!.owner_id}/items/${item!.id}-back-${stamp}.${ext}`;
      const up = await db.upload(back_path, back.cutout, { contentType: back.cutout.type });
      if (up.error) throw up.error;
      const back_original_path = `${item!.owner_id}/originals/${item!.id}-back-${stamp}.jpg`;
      const up2 = await db.upload(back_original_path, back.original, { contentType: "image/jpeg" });
      const old = [item!.back_path, item!.back_original_path].filter(Boolean) as string[];
      const patch = { back_path, back_original_path: up2.error ? null : back_original_path };
      const { error } = await supabase().from("items").update(patch).eq("id", item!.id);
      if (error) throw error;
      if (old.length) { await db.remove(old); old.forEach(forgetUrl); }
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

  async function wore() {
    await supabase().rpc("mark_worn", { item_ids: [item!.id] });
    const next = { ...item!, wear_count: item!.wear_count + 1, last_worn: new Date().toISOString().slice(0, 10) };
    setItem(next); setDraft({ ...draft!, wear_count: next.wear_count, last_worn: next.last_worn });
  }

  async function remove() {
    if (!confirm(`Remove “${item!.name}” from your closet? This can't be undone.`)) return;
    const db = supabase();
    const paths = [item!.image_path, item!.studio_path, item!.back_path, item!.back_original_path].filter(Boolean) as string[];
    await db.storage.from(BUCKET).remove(paths);
    const { error } = await db.from("items").delete().eq("id", item!.id);
    if (error) return setError(error.message);
    router.replace("/closet");
  }

  async function makeStudio() {
    setStudio({ busy: true, step: "Making a studio photo… this takes up to a minute" });
    setError("");
    try {
      const { onWhite, cutoutFromStudio } = await import("@/lib/vision/process");
      const db = supabase().storage.from(BUCKET);
      // Prefer the original photo (most detail); fall back to the cut-out on white.
      let photo: Blob | null = null;
      if (item!.original_path) photo = (await db.download(item!.original_path)).data;
      if (!photo) {
        const { data } = await db.download(item!.image_path);
        if (!data) throw new Error("Couldn't load the photo.");
        photo = await onWhite(data);
      }
      const description = item!.ai_description
        || [item!.name, item!.color && `main colour ${item!.color}`, categoryLabel(item!.category).toLowerCase(), item!.material, item!.pattern, item!.notes]
          .filter(Boolean).join(", ");
      const img = await aiRedraw(photo, { description, color: item!.color ?? "", box_2d: null, category: item!.category }, session!.access_token);
      setStudio({ busy: true, step: "Cutting out the new photo…" });
      const cut = await cutoutFromStudio(img);
      setStudio({ busy: false, step: "", preview: URL.createObjectURL(cut), blob: cut });
    } catch (e: any) {
      setStudio({ busy: false, step: "" });
      setError(e?.message ?? String(e));
    }
  }

  async function keepStudio() {
    if (!studio.blob) return;
    const db = supabase();
    const ext = studio.blob.type === "image/webp" ? "webp" : "png";
    const path = `${item!.owner_id}/items/${item!.id}-studio-${Date.now()}.${ext}`;
    const { error } = await db.storage.from(BUCKET).upload(path, studio.blob, { contentType: studio.blob.type });
    if (error) return setError(error.message);
    if (item!.studio_path) { await db.storage.from(BUCKET).remove([item!.studio_path]); forgetUrl(item!.studio_path); }
    await db.from("items").update({ studio_path: path, use_studio: true }).eq("id", item!.id);
    const next = { ...item!, studio_path: path, use_studio: true };
    setItem(next); setDraft({ ...draft!, studio_path: path, use_studio: true });
    URL.revokeObjectURL(studio.preview!);
    setStudio({ busy: false, step: "" });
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
          {studio.preview && <span className="absolute left-3 top-3 rounded-full bg-ink px-3 py-1 text-xs text-white">Studio preview</span>}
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
          <div className="mt-3">
            <input ref={backRef} type="file" accept="image/*" className="hidden" onChange={addBack} />
            <button type="button" className="btn btn-ghost !py-1.5 text-sm" disabled={backBusy} onClick={() => backRef.current?.click()}>
              {backBusy ? "Adding the back…" : item.back_path ? "Replace back side" : "Add back side"}
            </button>
            {!item.back_path && !backBusy && <span className="ml-3 text-xs text-mute">For prints or details on the back.</span>}
          </div>
        )}

        {mine && studioEnabled && (
          <div className="mt-5 rounded-2xl bg-paper p-4">
            <h2 className="font-bold">Studio look</h2>
            <p className="mt-1 text-sm text-mute">
              AI redraws this piece as a smooth, wrinkle-free flat-lay (about 0.15 AED). Your current photo is always kept, so you can switch back.
            </p>
            {studio.busy ? (
              <div className="mt-3"><Spinner label={studio.step} /></div>
            ) : studio.preview ? (
              <div className="mt-3 flex gap-2">
                <button className="btn btn-primary" onClick={keepStudio}>Use studio look</button>
                <button className="btn btn-ghost" onClick={() => { URL.revokeObjectURL(studio.preview!); setStudio({ busy: false, step: "" }); }}>Discard</button>
              </div>
            ) : (
              <button className="btn btn-ghost mt-3" onClick={makeStudio}>{item.studio_path ? "Make a new studio look" : "Make studio look"}</button>
            )}
          </div>
        )}
      </div>

      <div>
        {!mine && owner && (
          <Link href={`/u/${owner.username}`} className="mb-3 inline-block text-sm text-mute hover:text-ink">← {personName(owner)}'s closet</Link>
        )}
        {mine ? (
          <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
            <input className="w-full bg-transparent font-display text-3xl font-bold outline-none focus:underline" value={draft.name} onChange={(e) => set({ name: e.target.value })} aria-label="Name" />
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Category</span>
                <select className="field" value={draft.category} onChange={(e) => set({ category: e.target.value })}>
                  {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Colour</span>
                <div className="flex items-center gap-2">
                  <span className="h-6 w-6 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: item.color_hex ?? "#ccc" }} />
                  <input className="field" value={draft.color ?? ""} onChange={(e) => set({ color: e.target.value })} />
                </div>
              </label>
            </div>
            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Brand</span>
                <input className="field" placeholder="Optional" value={draft.brand ?? ""} onChange={(e) => set({ brand: e.target.value })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Size</span>
                <input className="field" value={draft.size ?? ""} onChange={(e) => set({ size: e.target.value })} />
              </label>
            </div>
            {studioEnabled && (
              <div className="-mt-2">
                <input ref={labelRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={scanLabel} />
                <button type="button" className="text-sm font-medium text-cobalt hover:underline disabled:opacity-50" disabled={labelBusy} onClick={() => labelRef.current?.click()}>
                  {labelBusy ? "Reading label…" : "Scan the label to fill brand, size, fabric and care"}
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Fabric</span>
                <input className="field" placeholder="e.g. 100% cotton" value={draft.material ?? ""} onChange={(e) => set({ material: e.target.value })} />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Pattern</span>
                <input className="field" placeholder="e.g. striped" value={draft.pattern ?? ""} onChange={(e) => set({ pattern: e.target.value })} />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Style</span>
              <select className="field" value={draft.formality ?? ""} onChange={(e) => set({ formality: e.target.value || null })}>
                <option value="">Not set</option>
                {FORMALITY.map((f) => <option key={f} value={f}>{f[0].toUpperCase() + f.slice(1)}</option>)}
              </select>
            </label>
            <div>
              <span className="mb-1 block text-sm font-medium">Seasons</span>
              <div className="flex flex-wrap gap-1.5">
                {SEASONS.map((s) => (
                  <button key={s} type="button" className="chip capitalize" aria-pressed={draft.seasons.includes(s)}
                    onClick={() => set({ seasons: draft.seasons.includes(s) ? draft.seasons.filter((x) => x !== s) : [...draft.seasons, s] })}>{s}</button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Tags</span>
              <input className="field" placeholder="work, linen, gift from mum" value={draft.tags.join(", ")}
                onChange={(e) => set({ tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Care</span>
              <input className="field" placeholder="e.g. Machine wash 30°C" value={draft.care ?? ""} onChange={(e) => set({ care: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Notes</span>
              <textarea className="field min-h-20" value={draft.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Size, where it's from, how to wash it…" />
            </label>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex items-center gap-2"><input type="checkbox" checked={draft.favorite} onChange={(e) => set({ favorite: e.target.checked })} /> Favourite</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={draft.is_private} onChange={(e) => set({ is_private: e.target.checked })} /> Only me (hide from friends and partner)</label>
            </div>
            <ErrorNote>{error}</ErrorNote>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
              {saved && <span className="text-sm text-mute">Saved</span>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-sm text-mute">
                Worn {item.wear_count} time{item.wear_count === 1 ? "" : "s"}
                {item.last_worn && `, last on ${new Date(item.last_worn).toLocaleDateString()}`}
              </p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-ghost" onClick={wore}>I wore this today</button>
                <button type="button" className="btn btn-danger" onClick={remove}>Remove</button>
              </div>
            </div>
          </form>
        ) : (
          <div>
            <h1 className="text-3xl font-bold">{item.name}</h1>
            {item.brand && <p className="mt-1 text-lg font-medium">{item.brand}</p>}
            <p className="mt-2 capitalize text-mute">{[categoryLabel(item.category), item.color, item.seasons.join(" / ")].filter(Boolean).join(", ")}</p>
            {item.tags.length > 0 && <p className="mt-3 flex flex-wrap gap-1.5">{item.tags.map((t) => <span key={t} className="chip">{t}</span>)}</p>}
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {([["Size", item.size], ["Fabric", item.material], ["Pattern", item.pattern], ["Style", item.formality], ["Care", item.care]] as const)
                .filter(([, v]) => v).map(([k, v]) => (<Fragment key={k}><dt className="text-mute">{k}</dt><dd>{v}</dd></Fragment>))}
            </dl>
            {item.notes && <p className="mt-4 whitespace-pre-wrap">{item.notes}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
