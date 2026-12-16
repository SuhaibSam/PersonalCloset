"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { signedUrls, supabase } from "@/lib/supabase";
import { downloadPhoto, forgetUrl, fetchPhoto } from "@/lib/photos";
import type { Design } from "@/lib/designs";
import type { Item, Outfit, OutfitWear } from "@/lib/types";
import { backupTexts, photoJobs } from "@/lib/backupFormat";
import { isNativeApp, shareFileNative } from "@/lib/native";
import { ErrorNote } from "./ui";

const AT_ONCE = 6;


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

      const { data: wearRows } = await db.from("outfit_wears").select("*").eq("owner_id", uid).order("day");
      const { data: selfies } = await db.from("wear_selfies").select("id, day, title, path").order("day"); // none yet, or the table isn't there: fine
      const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};
      const { jobs, itemFolders, designFolders } = photoJobs(list, designs, originals, selfies ?? []);
      setProgress({ done: 0, total: jobs.length });

      const urls = await signedUrls(jobs.map((j) => j.path));
      let next = 0, count = 0;
      const failed: string[] = [];
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, async () => {
        while (next < jobs.length) {
          const job = jobs[next++];
          try {
            const r = urls[job.path] ? await fetchPhoto(urls[job.path]).catch(() => null) : null;
            let data: Blob | null = r?.ok ? await r.blob() : null;
            if (!data) { forgetUrl(job.path); data = await downloadPhoto(job.path); } // an old link: try a fresh one
            if (!data) throw new Error("missing");
            files[job.name] = [new Uint8Array(await data.arrayBuffer()), { level: 0 }]; // photos are already compressed
          } catch { failed.push(job.name); }
          setProgress({ done: ++count, total: jobs.length });
        }
      }));

      const texts = backupTexts({ items: list, outfits: (outfits ?? []) as Outfit[], designs, wears: (wearRows ?? []) as OutfitWear[], profile, itemFolders, designFolders, failed });
      files["closet.csv"] = strToU8(texts.csv);
      files["closet.json"] = strToU8(texts.json);
      files["READ ME.txt"] = strToU8(texts.readme);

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
