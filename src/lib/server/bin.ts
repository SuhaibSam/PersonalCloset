import "server-only";
import { BUCKET } from "@/lib/constants";
import { admin } from "./ai";
import { deleteObject, r2Configured } from "./r2";

// Recently deleted: after 30 days, pieces and outfits in the bin go for good, with the piece's
// photos (in Cloudflare and in Supabase Storage). Run by the daily job.

const DAYS = 30;
const PHOTO_COLS = ["image_path", "original_path", "studio_path", "back_path", "back_original_path"] as const;

export async function emptyOldBins(): Promise<{ items: number; outfits: number; photos: number }> {
  const db = admin();
  const before = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const { data: items, error } = await db.from("items").select(`id, ${PHOTO_COLS.join(", ")}`).lt("deleted_at", before).limit(500);
  if (error) throw new Error(error.message);
  const rows = (items ?? []) as unknown as Record<string, string | null>[];
  const paths = rows.flatMap((r) => PHOTO_COLS.map((c) => r[c])).filter((p): p is string => Boolean(p));
  if (rows.length) {
    const { error: del } = await db.from("items").delete().in("id", rows.map((r) => r.id as string));
    if (del) throw new Error(del.message);
  }
  // photos only after the pieces are gone (a failed delete never leaves a piece without photos)
  if (paths.length) {
    for (let i = 0; i < paths.length; i += 100) await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (r2Configured()) {
      for (let i = 0; i < paths.length; i += 8) await Promise.all(paths.slice(i, i + 8).map((p) => deleteObject(p).catch(() => undefined)));
      for (let i = 0; i < paths.length; i += 100) await db.from("photos_r2").delete().in("path", paths.slice(i, i + 100));
    }
  }
  const { data: outfits } = await db.from("outfits").delete().lt("deleted_at", before).select("id");
  return { items: rows.length, outfits: (outfits ?? []).length, photos: paths.length };
}
