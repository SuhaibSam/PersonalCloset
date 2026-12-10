import { BUCKET } from "@/lib/constants";
import { admin, isOwner, json, requestUser, serviceKeyWorks } from "@/lib/server/ai";
import { putObject, r2Check, r2Configured } from "@/lib/server/r2";

export const runtime = "nodejs";
export const maxDuration = 60;

// Moving everyone's photos from Supabase to Cloudflare (site owner only), a batch at a time:
//   status: how far along it is
//   copy:   copy the next batch to Cloudflare (Supabase keeps its copy)
//   clean:  once everything is copied, delete Supabase's copies to free the space
// Safe to repeat or stop at any point: photos are read from wherever they are.

/** Every photo the app knows about (pieces and designs). */
async function allPaths(): Promise<string[]> {
  const db = admin();
  const out = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("items").select("image_path, original_path, studio_path, back_path, back_original_path").range(from, from + 999);
    if (error) throw new Error(`Couldn't read the closets: ${error.message}`);
    for (const r of data ?? []) Object.values(r).forEach((p) => p && out.add(p as string));
    if (!data || data.length < 1000) break;
  }
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("designs").select("image_path, fabric_path, detail_path").range(from, from + 999);
    if (error) break; // no designs table: fine
    for (const r of data ?? []) Object.values(r).forEach((p) => p && out.add(p as string));
    if (!data || data.length < 1000) break;
  }
  return [...out];
}

async function moved(): Promise<Map<string, boolean>> {
  const m = new Map<string, boolean>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin().from("photos_r2").select("path, supabase_deleted").range(from, from + 999);
    if (error) throw new Error(`Couldn't read photo storage: ${error.message}${/photos_r2/.test(error.message) ? " (run photos_r2.sql in Supabase)" : ""}`);
    for (const r of data ?? []) m.set(r.path as string, Boolean(r.supabase_deleted));
    if (!data || data.length < 1000) break;
  }
  return m;
}

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!(await isOwner(req))) return json({ error: "Only the site owner can do this." }, 403);
  const keyProblem = await serviceKeyWorks();
  if (keyProblem) return json({ configured: r2Configured(), problem: keyProblem });
  if (!r2Configured()) return json({ configured: false });

  const { step } = (await req.json().catch(() => ({}))) as { step?: string };
  const started = Date.now();
  try {
    const problem = await r2Check();
    if (problem) return json({ configured: true, problem });

    const paths = await allPaths();
    const done = await moved();
    const todo = paths.filter((p) => !done.has(p));
    const missing: string[] = [];

    if (step === "copy") {
      let n = 0;
      for (const p of todo) {
        if (Date.now() - started > 40_000) break; // stay well inside the time limit; the app asks again
        const { data, error } = await admin().storage.from(BUCKET).download(p);
        if (error || !data) {
          // the record points to a photo that doesn't exist anywhere (it was already missing):
          // note it as done, so it doesn't hold up the move
          missing.push(p);
          const { error: noted } = await admin().from("photos_r2").upsert({ path: p, supabase_deleted: true });
          if (noted) throw new Error(`Couldn't save progress: ${noted.message}`);
          done.set(p, true);
          continue;
        }
        await putObject(p, data, data.type || "application/octet-stream");
        const { error: noted } = await admin().from("photos_r2").upsert({ path: p, supabase_deleted: false });
        if (noted) throw new Error(`Couldn't save progress: ${noted.message}`);
        done.set(p, false); n++;
      }
      return json({ configured: true, copied: n, missing: missing.length, ...counts(paths, done, []) });
    }

    if (step === "clean") {
      if (paths.some((p) => !done.has(p))) {
        return json({ error: "Copy everything to Cloudflare first.", configured: true, ...counts(paths, done, []) }, 409);
      }
      const old = [...done].filter(([, deleted]) => !deleted).map(([p]) => p);
      let n = 0;
      for (let i = 0; i < old.length && Date.now() - started < 40_000; i += 100) {
        const batch = old.slice(i, i + 100);
        const { error: rm } = await admin().storage.from(BUCKET).remove(batch);
        if (rm) throw new Error(`Couldn't delete the old copies: ${rm.message}`);
        const { error: noted } = await admin().from("photos_r2").update({ supabase_deleted: true }).in("path", batch);
        if (noted) throw new Error(`Couldn't save progress: ${noted.message}`);
        batch.forEach((p) => done.set(p, true)); n += batch.length;
      }
      return json({ configured: true, cleaned: n, ...counts(paths, done, []) });
    }

    return json({ configured: true, ...counts(paths, done, []) });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
}

function counts(paths: string[], done: Map<string, boolean>, missing: string[]) {
  const inCloud = paths.filter((p) => done.has(p)).length;
  const cleaned = paths.filter((p) => done.get(p) === true).length;
  return { total: paths.length, inCloud, toCopy: paths.length - inCloud - missing.length, toClean: inCloud - cleaned };
}
