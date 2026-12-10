import "server-only";
import { createClient } from "@supabase/supabase-js";
import { BUCKET } from "@/lib/constants";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";
import { admin } from "./ai";
import { getObject, r2Configured, signedGet } from "./r2";

// Where each photo lives: Cloudflare R2 (listed in photos_r2) or, until it's moved, Supabase.

/** A path inside someone's own folder: "<their id>/<folders>/<file>", nothing sneaky. */
export const ownPath = (uid: string, path: string) =>
  typeof path === "string" && path.length < 300 && path.startsWith(`${uid}/`) && !path.includes("..") && !path.includes("//") && /^[\w\-./]+$/.test(path);

/** Which of these paths are already in Cloudflare. */
export async function inR2(paths: string[]): Promise<Set<string>> {
  if (!paths.length || !r2Configured()) return new Set();
  const out = new Set<string>();
  for (let i = 0; i < paths.length; i += 200) {
    const { data, error } = await admin().from("photos_r2").select("path").in("path", paths.slice(i, i + 200));
    // guessing "not moved" would hand out links to the wrong place: stop instead
    if (error) throw new Error(`Couldn't check where photos live: ${error.message}`);
    (data ?? []).forEach((r) => out.add(r.path as string));
  }
  return out;
}

/** The photos among `paths` this signed-in person may open (their own, or a friend's/partner's shared piece). */
export async function readable(token: string, paths: string[]): Promise<string[]> {
  const asThem = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { headers: { authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data, error } = await asThem.rpc("readable_photos", { paths });
  if (error) throw new Error(error.message);
  return (data ?? []) as string[];
}

/** Links to open these photos, wherever they are. */
export async function signUrls(paths: string[], seconds: number): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const there = await inR2(paths);
  await Promise.all([...there].map(async (p) => { out[p] = await signedGet(p, seconds); }));
  const rest = paths.filter((p) => !there.has(p));
  for (let i = 0; i < rest.length; i += 100) {
    const { data } = await admin().storage.from(BUCKET).createSignedUrls(rest.slice(i, i + 100), seconds);
    for (const r of data ?? []) if (r.path && r.signedUrl) out[r.path] = r.signedUrl;
  }
  return out;
}

/** The photo itself (for the server's own use, e.g. hijab points). */
export async function readPhoto(path: string): Promise<Blob | null> {
  if ((await inR2([path])).has(path)) return getObject(path);
  const { data } = await admin().storage.from(BUCKET).download(path);
  return data ?? null;
}
