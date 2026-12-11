"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { uploadPhoto } from "@/lib/photos";
import type { Item, Outfit, OutfitWear } from "@/lib/types";
import { CATEGORIES } from "@/lib/constants";
import type { Design } from "@/lib/designs";
import { ErrorNote } from "./ui";

// Me → Back up and restore → Restore from a backup.
// Reads a zip made by "Download my closet" and puts its pieces, outfits and designs back,
// with fresh copies of their photos. Pieces and outfits you already have are skipped, so restoring
// the same backup twice doesn't make doubles.

const MAX_PHOTO = 15_000_000;
const TYPES: Record<string, string> = { png: "image/png", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", avif: "image/avif" };
const KNOWN = new Set<string>(CATEGORIES.map((c) => c.id));

type Backup = { items: (Item & { photo_folder?: string })[]; outfits: Outfit[]; designs?: (Design & { design_folder?: string })[]; wears?: OutfitWear[] };
type Plan = {
  source: Source; // the zip, or the backup in Google Drive
  newItems: Backup["items"];
  newOutfits: Outfit[];
  newDesigns: NonNullable<Backup["designs"]>;
  wears: OutfitWear[];
  have: Map<string, string>; // backup item id → the matching piece already in your closet
  skipped: number;
  skippedOutfits: number;
};

/** Where the backup's files come from: a zip on the phone, or the "HangTag backup" folder in Google Drive. */
type Source = { has: (name: string) => boolean; get: (name: string) => Promise<Uint8Array | null>; where: "zip" | "drive" };

async function driveCall(body: object) {
  const { data: { session } } = await supabase().auth.getSession();
  return fetch("/api/drive", { method: "POST", headers: { authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" }, body: JSON.stringify(body) });
}

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : null);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 30).map((x) => x.slice(0, 60)) : []);
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

export function RestoreCloset() {
  const { session } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [drive, setDrive] = useState(false); // Google Drive connected: restore straight from it
  useEffect(() => {
    if (!session) return;
    supabase().auth.getSession().then(({ data }) => fetch("/api/drive", { headers: { authorization: `Bearer ${data.session?.access_token ?? ""}` } }))
      .then((r) => r.json()).then((j) => setDrive(Boolean(j?.connected))).catch(() => {});
  }, [session]);

  /** A zip from Download my closet (or a backup folder downloaded from Drive, which Drive zips). */
  async function open(file: File | undefined) {
    if (!file || !session) return;
    setError(""); setDone(""); setPlan(null); setReading(true);
    try {
      const { unzip, strFromU8 } = await import("fflate");
      const data = new Uint8Array(await file.arrayBuffer());
      const files = await new Promise<Record<string, Uint8Array>>((res, rej) => unzip(data, (err, out) => (err ? rej(err) : res(out))))
        .catch(() => { throw new Error("That file isn't a zip. Choose the zip you got from Download my closet."); });
      const json = Object.keys(files).filter((k) => k === "closet.json" || k.endsWith("/closet.json")).sort((a, b) => a.length - b.length)[0];
      if (!json) throw new Error("This zip has no closet.json in it, so it isn't a HangTag backup.");
      const prefix = json.slice(0, -"closet.json".length); // in case the zip was re-zipped inside a folder
      await read(strFromU8(files[json]), {
        where: "zip",
        has: (name) => Boolean(files[prefix + name]),
        get: async (name) => files[prefix + name] ?? null,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
      if (input.current) input.current.value = "";
    }
  }

  /** The "HangTag backup" folder in your Google Drive, straight from there. */
  async function openDrive() {
    if (!session) return;
    setError(""); setDone(""); setPlan(null); setReading(true);
    try {
      const r = await driveCall({ action: "manifest" });
      const m = (await r.json().catch(() => ({}))) as { json?: string; files?: Record<string, string>; error?: string };
      if (!r.ok || !m.json) throw new Error(m.error ?? `Couldn't read your Google Drive (${r.status}).`);
      const ids = m.files ?? {};
      await read(m.json, {
        where: "drive",
        has: (name) => Boolean(ids[name]),
        get: async (name) => {
          if (!ids[name]) return null;
          for (let attempt = 0; attempt < 2; attempt++) {
            const f = await driveCall({ action: "file", id: ids[name] }).catch(() => null);
            if (f?.ok) return new Uint8Array(await f.arrayBuffer());
            if (f && f.status < 500) return null;
          }
          return null;
        },
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  }

  async function read(text: string, source: Source) {
    if (!session) return;
    {
      let backup: Backup;
      try { backup = JSON.parse(text); } catch { throw new Error("The backup's closet.json is damaged."); }
      if (!Array.isArray(backup?.items)) throw new Error("This doesn't look like a HangTag backup.");
      const outfits = Array.isArray(backup.outfits) ? backup.outfits : [];

      // what's already in your closet
      const db = supabase();
      const uid = session.user.id;
      const [{ data: mine, error: e1 }, { data: myOutfits, error: e2 }, { data: myDesigns }] = await Promise.all([
        db.from("items").select("id, name, created_at").eq("owner_id", uid),
        db.from("outfits").select("id, title, created_at").eq("owner_id", uid),
        db.from("designs").select("id, title, created_at").eq("owner_id", uid),
      ]);
      if (e1 || e2) throw new Error((e1 ?? e2)!.message);
      const byId = new Set((mine ?? []).map((i) => i.id));
      const byKey = new Map((mine ?? []).map((i) => [`${i.name}|${i.created_at}`, i.id]));
      const have = new Map<string, string>();
      const newItems: Backup["items"] = [];
      for (const it of backup.items) {
        if (!it || typeof it.id !== "string") continue;
        const same = byId.has(it.id) ? it.id : byKey.get(`${it.name}|${it.created_at}`);
        if (same) have.set(it.id, same); else newItems.push(it);
      }
      const outfitIds = new Set((myOutfits ?? []).map((o) => o.id));
      const outfitKeys = new Set((myOutfits ?? []).map((o) => `${o.title}|${o.created_at}`));
      const newOutfits = outfits.filter((o) => o && typeof o.id === "string" && !outfitIds.has(o.id) && !outfitKeys.has(`${o.title}|${o.created_at}`));
      const designIds = new Set((myDesigns ?? []).map((d) => d.id));
      const designKeys = new Set((myDesigns ?? []).map((d) => `${d.title}|${d.created_at}`));
      const newDesigns = (Array.isArray(backup.designs) ? backup.designs : [])
        .filter((d) => d && typeof d.id === "string" && !designIds.has(d.id) && !designKeys.has(`${d.title}|${d.created_at}`));
      setPlan({
        source, newItems, newOutfits, newDesigns, have,
        wears: Array.isArray(backup.wears) ? backup.wears.filter((w) => w && typeof w.day === "string") : [],
        skipped: backup.items.length - newItems.length, skippedOutfits: outfits.length - newOutfits.length,
      });
    }
  }

  async function restore() {
    if (!plan || !session) return;
    setError(""); setDone("");
    const uid = session.user.id;
    const db = supabase();
    const ids = new Map(plan.have); // backup item id → id in your closet
    const missing: string[] = [];
    let added = 0;
    const total = plan.newItems.length + plan.newDesigns.length + 1;
    setProgress({ done: 0, total });
    try {
      const photo = async (folder: string | undefined, label: string) => {
        if (!folder) return null;
        for (const [ext, type] of Object.entries(TYPES)) {
          const name = `${folder}/${label}.${ext}`;
          if (!plan.source.has(name)) continue;
          const data = await plan.source.get(name);
          if (data && data.length <= MAX_PHOTO) return { blob: new Blob([data as BlobPart], { type }), ext: ext === "jpeg" ? "jpg" : ext };
        }
        return null;
      };
      const put = async (p: { blob: Blob; ext: string } | null, path: string) => {
        if (!p) return null;
        const { error } = await uploadPhoto(`${path}.${p.ext}`, p.blob);
        return error ? null : `${path}.${p.ext}`;
      };

      for (const [n, it] of plan.newItems.entries()) {
        const id = crypto.randomUUID();
        const cut = await photo(it.photo_folder, "cut-out");
        const image_path = await put(cut, `${uid}/items/${id}`);
        if (!image_path) { missing.push(String(it.name ?? "A piece")); setProgress({ done: n + 1, total }); continue; }
        const studio_path = await put(await photo(it.photo_folder, "studio"), `${uid}/items/${id}-studio`);
        const back_path = await put(await photo(it.photo_folder, "back"), `${uid}/items/${id}-back`);
        const original_path = await put(await photo(it.photo_folder, "original photo"), `${uid}/originals/${id}`);
        const back_original_path = await put(await photo(it.photo_folder, "original photo (back)"), `${uid}/originals/${id}-back`);
        // a hijab's or dupatta's saved fitting points belong to one picture: keep them only for that picture
        const fit = it.fit && typeof it.fit === "object"
          ? (it.fit.path === it.image_path ? { ...it.fit, path: image_path } : it.fit.path === it.studio_path && studio_path ? { ...it.fit, path: studio_path } : null)
          : null;
        const row = {
          id, owner_id: uid, image_path, studio_path, back_path, original_path, back_original_path,
          use_studio: !!studio_path && it.use_studio !== false,
          name: str(it.name, 120) || "Untitled",
          category: KNOWN.has(it.category) ? it.category : "other",
          color: str(it.color, 60), color_hex: str(it.color_hex, 9), seasons: strs(it.seasons), tags: strs(it.tags),
          notes: str(it.notes, 2000) ?? "", brand: str(it.brand, 80), size: str(it.size, 30), material: str(it.material, 120),
          pattern: str(it.pattern, 120), formality: str(it.formality, 40), care: str(it.care, 300), ai_description: str(it.ai_description, 1000),
          facing: str(it.facing, 10), fit,
          is_private: it.is_private === true, favorite: it.favorite === true,
          wear_count: Number.isInteger(it.wear_count) && it.wear_count >= 0 ? it.wear_count : 0,
          last_worn: day(it.last_worn), prev_worn: day(it.prev_worn),
          ...(typeof it.created_at === "string" && !Number.isNaN(Date.parse(it.created_at)) ? { created_at: it.created_at } : {}),
        };
        const { error } = await db.from("items").insert(row);
        if (error) { missing.push(row.name); } else { ids.set(it.id, id); added++; }
        setProgress({ done: n + 1, total });
      }

      // Fabric Studio designs, with their fabric photo and close-up
      let designsAdded = 0;
      for (const [n, d] of plan.newDesigns.entries()) {
        const id = crypto.randomUUID();
        const image_path = await put(await photo(d.design_folder, "design"), `${uid}/designs/${id}`);
        if (!image_path) { missing.push(`${d.title || d.garment || "A design"} (design)`); setProgress({ done: plan.newItems.length + n + 1, total }); continue; }
        const fabric_path = await put(await photo(d.design_folder, "fabric"), `${uid}/designs/${id}-fabric`);
        const detail_path = await put(await photo(d.design_folder, "close-up"), `${uid}/designs/${id}-detail`);
        const { error } = await db.from("designs").insert({
          id, owner_id: uid, image_path, fabric_path, detail_path,
          title: str(d.title, 120) ?? "", garment: str(d.garment, 80) ?? "", notes: str(d.notes, 2000) ?? "", material: str(d.material, 80) ?? "",
          category: KNOWN.has(d.category) ? d.category : "other",
          fabric: d.fabric && typeof d.fabric === "object" && !Array.isArray(d.fabric) ? d.fabric : {},
          status: d.status === "tailor" || d.status === "made" ? d.status : "idea",
          item_id: d.item_id ? ids.get(d.item_id) ?? null : null,
          ...(typeof d.created_at === "string" && !Number.isNaN(Date.parse(d.created_at)) ? { created_at: d.created_at } : {}),
        });
        if (error) missing.push(`${d.title || d.garment} (design)`); else designsAdded++;
        setProgress({ done: plan.newItems.length + n + 1, total });
      }

      // outfits: point them at the restored pieces. Pieces that belonged to a partner keep their ids.
      let outfitsAdded = 0;
      const outfitIds = new Map<string, string>(); // backup outfit id → new id
      const rows = plan.newOutfits.map((o) => ({
        id: (() => { const id = crypto.randomUUID(); outfitIds.set(o.id, id); return id; })(),
        owner_id: uid, created_by: uid,
        event: str(o.event, 120) ?? "", people: strs(o.people),
        title: str(o.title, 120) || "Outfit", occasion: str(o.occasion, 60) ?? "", note: str(o.note, 1000) ?? "", reply: str(o.reply, 1000) ?? "",
        planned_for: day(o.planned_for),
        status: o.status === "accepted" || o.status === "declined" ? o.status : "saved",
        layout: (Array.isArray(o.layout) ? o.layout : []).filter((l) => l && typeof l.item_id === "string").map((l) => ({ ...l, item_id: ids.get(l.item_id) ?? l.item_id })),
        avatar: o.avatar && typeof o.avatar === "object" ? o.avatar : null,
        ...(typeof o.created_at === "string" && !Number.isNaN(Date.parse(o.created_at)) ? { created_at: o.created_at } : {}),
      })).filter((o) => o.layout.length);
      for (let i = 0; i < rows.length; i += 50) {
        const { error } = await db.from("outfits").insert(rows.slice(i, i + 50));
        if (!error) outfitsAdded += Math.min(50, rows.length - i);
      }

      // where you wore them (event memory): skip ones already here (same day and outfit name)
      if (plan.wears.length) {
        const { data: mine } = await db.from("outfit_wears").select("day, title").eq("owner_id", uid);
        const seen = new Set((mine ?? []).map((w) => `${w.day}|${w.title}`));
        const wearRows = plan.wears.filter((w) => !seen.has(`${day(w.day)}|${w.title}`)).map((w) => ({
          owner_id: uid, day: day(w.day)!, title: str(w.title, 120) ?? "", event: str(w.event, 120) ?? "", people: strs(w.people),
          outfit_id: w.outfit_id ? outfitIds.get(w.outfit_id) ?? null : null,
          item_ids: (Array.isArray(w.item_ids) ? w.item_ids : []).map((id) => ids.get(id) ?? id).filter((id) => typeof id === "string").slice(0, 40),
        })).filter((w) => w.day);
        for (let i = 0; i < wearRows.length; i += 100) await db.from("outfit_wears").insert(wearRows.slice(i, i + 100));
      }
      setProgress(null);
      setPlan(null);
      setDone([
        `Restored ${added} ${added === 1 ? "piece" : "pieces"}, ${outfitsAdded} ${outfitsAdded === 1 ? "outfit" : "outfits"} and ${designsAdded} ${designsAdded === 1 ? "design" : "designs"}.`,
        plan.skipped ? `${plan.skipped} ${plan.skipped === 1 ? "piece was" : "pieces were"} already in your closet, so ${plan.skipped === 1 ? "it was" : "they were"} skipped.` : "",
        missing.length ? `${missing.length} couldn't be restored because ${missing.length === 1 ? "its photo is" : "their photos are"} missing from the backup: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}.` : "",
      ].filter(Boolean).join(" "));
    } catch (e) {
      setProgress(null);
      setError(`The restore stopped: ${(e as Error).message}. Pieces restored so far are kept; restore again to finish the rest.`);
    }
  }

  const busy = reading || !!progress;
  return (
    <div className="mt-5 border-t border-line/70 pt-4">
      <h3 className="font-semibold">Restore from a backup</h3>
      <p className="mt-1 text-sm text-mute">Put pieces, outfits and designs back from a Download my closet zip{drive ? " or your Google Drive backup" : ""}. Anything already in your closet is skipped, so nothing is doubled.</p>
      <input ref={input} type="file" accept=".zip,application/zip,application/x-zip-compressed" className="hidden" onChange={(e) => open(e.target.files?.[0])} />
      {!plan && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-ghost" onClick={() => input.current?.click()} disabled={busy}>
            {reading ? "Reading the backup…" : "Choose a zip"}
          </button>
          {drive && (
            <button className="btn btn-ghost" onClick={openDrive} disabled={busy}>From Google Drive</button>
          )}
        </div>
      )}
      {plan && !progress && (
        <div className="mt-4 rounded-2xl bg-chalk p-4 text-sm">
          {plan.newItems.length || plan.newOutfits.length || plan.newDesigns.length ? (
            <p>
              This backup has <b>{plan.newItems.length} {plan.newItems.length === 1 ? "piece" : "pieces"}</b>,{" "}
              <b>{plan.newOutfits.length} {plan.newOutfits.length === 1 ? "outfit" : "outfits"}</b> and{" "}
              <b>{plan.newDesigns.length} {plan.newDesigns.length === 1 ? "design" : "designs"}</b> that aren&apos;t in your closet yet.
              {plan.skipped ? ` ${plan.skipped} ${plan.skipped === 1 ? "piece is" : "pieces are"} already here and will be skipped.` : ""}
            </p>
          ) : (
            <p>Everything in this backup is already in your closet.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {(plan.newItems.length > 0 || plan.newOutfits.length > 0 || plan.newDesigns.length > 0) && (
              <button className="btn btn-primary" onClick={restore}>Restore</button>
            )}
            <button className="btn btn-ghost" onClick={() => setPlan(null)}>Cancel</button>
          </div>
        </div>
      )}
      {progress && (
        <>
          <p className="mt-4 text-sm" role="status">Restoring {Math.min(progress.done + 1, progress.total)} of {progress.total}… Keep HangTag open.</p>
          <div className="mt-2 h-2 rounded-full bg-chalk"><div className="h-2 rounded-full bg-cobalt transition-[width]" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
        </>
      )}
      {done && <p className="mt-3 text-sm text-mute" role="status">{done}</p>}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
