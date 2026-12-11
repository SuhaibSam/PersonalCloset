"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { signedUrls, supabase } from "@/lib/supabase";
import { downloadPhoto, forgetUrl } from "@/lib/photos";
import type { Design } from "@/lib/designs";
import type { Item, Outfit } from "@/lib/types";
import { isNativeApp, shareFileNative } from "@/lib/native";
import { ErrorNote } from "./ui";

const AT_ONCE = 6;

const safe = (s: string) => s.replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/\s+/g, " ").slice(0, 50) || "item";
const ext = (path: string) => (path.match(/\.(\w{2,5})$/)?.[1] ?? "png").toLowerCase();
const csvCell = (v: unknown) => {
  const s = Array.isArray(v) ? v.join("; ") : v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Me → Download my closet: every item's photos, your Fabric Studio designs, a spreadsheet and a data file, in one zip. */
/** `bare`: no card or heading (when shown inside a collapsible row on Me). */
export function BackupCloset({ bare = false }: { bare?: boolean } = {}) {
  const { session, profile } = useAuth();
  const [originals, setOriginals] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function run() {
    if (!session) return;
    setError(""); setDone("");
    setProgress({ done: 0, total: 0 });
    try {
      const { zip, strToU8 } = await import("fflate");
      const db = supabase();
      const uid = session.user.id;
      const [{ data: items, error: e1 }, { data: outfits, error: e2 }, { data: designRows }] = await Promise.all([
        db.from("items").select("*").eq("owner_id", uid).order("created_at"),
        db.from("outfits").select("*").eq("owner_id", uid).order("created_at"),
        db.from("designs").select("*").eq("owner_id", uid).order("created_at"),
      ]);
      if (e1 || e2) throw new Error((e1 ?? e2)!.message);
      const list = (items ?? []) as Item[];
      const designs = (designRows ?? []) as Design[];

      // which pictures go in, and where
      const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
      const jobs: { path: string; name: string }[] = [];
      const folders = new Map<string, string>();
      for (const it of list) {
        const folder = `photos/${safe(it.name)} ${it.id.slice(0, 6)}`;
        folders.set(it.id, folder);
        const add = (path: string | null, label: string) => { if (path) jobs.push({ path, name: `${folder}/${label}.${ext(path)}` }); };
        add(it.image_path, "cut-out");
        add(it.studio_path, "studio");
        add(it.back_path, "back");
        if (originals) { add(it.original_path, "original photo"); add(it.back_original_path, "original photo (back)"); }
      }
      const designFolders = new Map<string, string>();
      for (const d of designs) {
        const folder = `designs/${safe(d.title || d.garment)} ${d.id.slice(0, 6)}`;
        designFolders.set(d.id, folder);
        if (d.image_path) jobs.push({ path: d.image_path, name: `${folder}/design.${ext(d.image_path)}` });
        if (d.fabric_path) jobs.push({ path: d.fabric_path, name: `${folder}/fabric.${ext(d.fabric_path)}` });
        if (d.detail_path) jobs.push({ path: d.detail_path, name: `${folder}/close-up.${ext(d.detail_path)}` });
      }
      setProgress({ done: 0, total: jobs.length });

      const urls = await signedUrls(jobs.map((j) => j.path));
      let next = 0, count = 0;
      const failed: string[] = [];
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, async () => {
        while (next < jobs.length) {
          const job = jobs[next++];
          try {
            const r = urls[job.path] ? await fetch(urls[job.path]).catch(() => null) : null;
            let data: Blob | null = r?.ok ? await r.blob() : null;
            if (!data) { forgetUrl(job.path); data = await downloadPhoto(job.path); } // an old link: try a fresh one
            if (!data) throw new Error("missing");
            files[job.name] = [new Uint8Array(await data.arrayBuffer()), { level: 0 }]; // photos are already compressed
          } catch { failed.push(job.name); }
          setProgress({ done: ++count, total: jobs.length });
        }
      }));

      const cols: (keyof Item)[] = ["name", "category", "color", "brand", "size", "material", "pattern", "formality", "seasons", "tags",
        "notes", "favorite", "wear_count", "last_worn", "is_private", "created_at", "id"];
      const csv = [["photo folder", ...cols].join(","), ...list.map((it) => [folders.get(it.id), ...cols.map((c) => it[c])].map(csvCell).join(","))].join("\n");
      files["closet.csv"] = strToU8("﻿" + csv); // BOM so Excel reads Arabic and accents correctly
      files["closet.json"] = strToU8(JSON.stringify({
        exported_at: new Date().toISOString(), app: "HangTag",
        profile: { username: profile?.username, display_name: profile?.display_name },
        items: list.map((it) => ({ ...it, photo_folder: folders.get(it.id) })),
        outfits: (outfits ?? []) as Outfit[],
        designs: designs.map((d) => ({ ...d, design_folder: designFolders.get(d.id) })),
      }, null, 2));
      files["READ ME.txt"] = strToU8([
        `HangTag closet backup for ${profile?.display_name || profile?.username}, made ${new Date().toLocaleString()}.`,
        "", `${list.length} pieces, ${(outfits ?? []).length} outfits and ${designs.length} Fabric Studio designs.`,
        "", "closet.csv  - all your pieces in a spreadsheet (opens in Excel, Numbers or Google Sheets)",
        "closet.json - everything, including outfits and designs, in a format apps can read",
        "photos/     - one folder per piece: the cut-out, the studio look and the back side (and the original photos if you chose them)",
        "designs/    - one folder per Fabric Studio design: the design, the fabric photo and the close-up",
        "", "To put it back: HangTag → Me → Back up and restore → Restore from a backup.",
        ...(failed.length ? ["", `${failed.length} photo(s) couldn't be downloaded:`, ...failed] : []),
      ].join("\n"));

      const data = await new Promise<Uint8Array>((res, rej) => zip(files, { level: 6 }, (err, out) => (err ? rej(err) : res(out))));
      const blob = new Blob([data as BlobPart], { type: "application/zip" });
      const zipName = `HangTag closet ${new Date().toISOString().slice(0, 10)}.zip`;
      if (isNativeApp()) {
        // Android app: the share sheet lets you save it to Files or Google Drive, or send it
        await shareFileNative(blob, zipName, "Save your HangTag backup");
        setDone(`Ready: ${list.length} pieces (${(blob.size / 1e6).toFixed(1)} MB). Choose where to save it.`);
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `HangTag closet ${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setDone(`Downloaded ${list.length} pieces (${(blob.size / 1e6).toFixed(1)} MB)${failed.length ? `. ${failed.length} photo(s) couldn't be included.` : "."}`);
    } catch (e) {
      setError(`The backup didn't finish: ${(e as Error).message}`);
    } finally {
      setProgress(null);
    }
  }

  return (
    <section className={bare ? "" : "mt-5 rounded-2xl bg-paper p-5"}>
      {!bare && <h2 className="text-lg font-bold">Download my closet</h2>}
      <p className="mt-1 text-sm text-mute">A zip with every piece&apos;s photos, your outfits, your Fabric Studio designs and a spreadsheet of your closet. Keep it as a backup.</p>
      <label className="mt-3 flex items-start gap-3">
        <input type="checkbox" className="mt-1" checked={originals} onChange={(e) => setOriginals(e.target.checked)} disabled={!!progress} />
        <span className="text-sm">Include the original photos <span className="text-mute">(a much bigger download)</span></span>
      </label>
      <button className="btn btn-ghost mt-4" onClick={run} disabled={!!progress}>
        {progress ? (progress.total ? `Downloading photos ${progress.done} of ${progress.total}…` : "Getting ready…") : "Download my closet"}
      </button>
      {progress && progress.total > 0 && (
        <div className="mt-3 h-2 rounded-full bg-chalk"><div className="h-2 rounded-full bg-cobalt transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
      )}
      {done && <p className="mt-3 text-sm text-mute" role="status">{done}</p>}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}
