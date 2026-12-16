// The layout of a HangTag backup, shared by "Download my closet" (a zip made on the phone) and
// the automatic Google Drive backup (made by the server), so Restore reads both the same way:
//   closet.json, closet.csv, READ ME.txt
//   photos/<piece name> <id>/cut-out.png, studio.png, back.png (original photo.jpg …)
//   designs/<design name> <id>/design.png, fabric.jpg, close-up.jpg
//   lookbook/<day> <outfit> <id>.jpg (wear-it selfies: a keepsake copy, Restore doesn't read them)

import type { Item, Outfit, OutfitWear } from "./types";
import type { Design } from "./designs";

export const safeName = (s: string) => s.replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/\s+/g, " ").slice(0, 50) || "item";
export const extOf = (path: string) => (path.match(/\.(\w{2,5})$/)?.[1] ?? "png").toLowerCase();
const csvCell = (v: unknown) => {
  const s = Array.isArray(v) ? v.join("; ") : v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export type PhotoJob = { path: string; name: string; folder: string };

/** Every picture in the backup: where it's stored, and its place in the backup. */
export function photoJobs(items: Item[], designs: Design[], originals: boolean, selfies: { id: string; day: string; title: string; path: string }[] = []) {
  const jobs: PhotoJob[] = [];
  const itemFolders = new Map<string, string>();
  const designFolders = new Map<string, string>();
  for (const it of items) {
    const folder = `photos/${safeName(it.name)} ${it.id.slice(0, 6)}`;
    itemFolders.set(it.id, folder);
    const add = (path: string | null | undefined, label: string) => { if (path) jobs.push({ path, folder, name: `${folder}/${label}.${extOf(path)}` }); };
    add(it.image_path, "cut-out");
    add(it.studio_path, "studio");
    add(it.back_path, "back");
    if (originals) { add(it.original_path, "original photo"); add(it.back_original_path, "original photo (back)"); }
  }
  for (const d of designs) {
    const folder = `designs/${safeName(d.title || d.garment)} ${d.id.slice(0, 6)}`;
    designFolders.set(d.id, folder);
    if (d.image_path) jobs.push({ path: d.image_path, folder, name: `${folder}/design.${extOf(d.image_path)}` });
    if (d.fabric_path) jobs.push({ path: d.fabric_path, folder, name: `${folder}/fabric.${extOf(d.fabric_path)}` });
    if (d.detail_path) jobs.push({ path: d.detail_path, folder, name: `${folder}/close-up.${extOf(d.detail_path)}` });
  }
  for (const s of selfies) {
    jobs.push({ path: s.path, folder: "lookbook", name: `lookbook/${s.day}${s.title ? ` ${safeName(s.title)}` : ""} ${s.id.slice(0, 6)}.${extOf(s.path)}` });
  }
  return { jobs, itemFolders, designFolders };
}

type Who = { username?: string | null; display_name?: string | null } | null | undefined;

/** closet.json, closet.csv and READ ME.txt. */
export function backupTexts(o: {
  items: Item[]; outfits: Outfit[]; designs: Design[]; wears: OutfitWear[]; profile: Who;
  itemFolders: Map<string, string>; designFolders: Map<string, string>; failed?: string[]; where?: string;
}) {
  const cols: (keyof Item)[] = ["name", "category", "color", "brand", "size", "material", "pattern", "formality", "seasons", "tags",
    "notes", "favorite", "wear_count", "last_worn", "is_private", "created_at", "id"];
  const csv = "﻿" + [["photo folder", ...cols].join(","), // BOM so Excel reads Arabic and accents correctly
    ...o.items.map((it) => [o.itemFolders.get(it.id), ...cols.map((c) => it[c])].map(csvCell).join(","))].join("\n");
  const json = JSON.stringify({
    exported_at: new Date().toISOString(), app: "HangTag",
    profile: { username: o.profile?.username, display_name: o.profile?.display_name },
    items: o.items.map((it) => ({ ...it, photo_folder: o.itemFolders.get(it.id) })),
    outfits: o.outfits,
    designs: o.designs.map((d) => ({ ...d, design_folder: o.designFolders.get(d.id) })),
    wears: o.wears,
  }, null, 2);
  const readme = [
    `HangTag closet backup for ${o.profile?.display_name || o.profile?.username || "you"}, made ${new Date().toUTCString()}.`,
    "", `${o.items.length} pieces, ${o.outfits.length} outfits and ${o.designs.length} Fabric Studio designs.`,
    "", "closet.csv  - all your pieces in a spreadsheet (opens in Excel, Numbers or Google Sheets)",
    "closet.json - everything, including outfits, designs and where you wore them, in a format apps can read",
    "photos/     - one folder per piece: the cut-out, the studio look and the back side",
    "designs/    - one folder per Fabric Studio design: the design, the fabric photo and the close-up",
    "lookbook/   - your mirror photos of outfits you wore (if you've added any)",
    "", o.where === "drive"
      ? "To put it back: download this folder (Google Drive zips it), then HangTag → Me → Back up and restore → Restore from a backup."
      : "To put it back: HangTag → Me → Back up and restore → Restore from a backup.",
    ...(o.failed?.length ? ["", `${o.failed.length} photo(s) couldn't be included:`, ...o.failed] : []),
  ].join("\n");
  return { json, csv, readme };
}
