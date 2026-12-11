import { BUCKET } from "@/lib/constants";
import { admin, isOwner, json, requestUser, serviceKeyWorks } from "@/lib/server/ai";
import { headObject, putObject, r2Check, r2Configured } from "@/lib/server/r2";

export const runtime = "nodejs";
export const maxDuration = 60;

// Moving everyone's photos from Supabase to Cloudflare (site owner only), a batch at a time:
//   status: how far along it is
//   copy:   copy the next batch to Cloudflare (Supabase keeps its copy)
//   clean:  once everything is copied, delete Supabase's copies to free the space
//           (each photo is checked to really be in Cloudflare first; if not, it's copied again)
//   check:  look for photos that are in neither place and put back any that can be found
//   forget: for photos that are gone for good, point the piece back at a photo it still has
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

  const { step, from: fromRaw, paths: lostPaths } = (await req.json().catch(() => ({}))) as { step?: string; from?: number; paths?: string[] };
  const from = Number.isInteger(fromRaw) && fromRaw! > 0 ? fromRaw! : 0;
  // Each request does a few seconds of work and reports back, so the count on screen keeps moving;
  // the app asks again until it's done.
  const ROUND = 8_000;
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
        if (Date.now() - started > ROUND) break; // report back; the app asks again
        const { data, error } = await admin().storage.from(BUCKET).download(p);
        if (error || !data) {
          // Only a photo that's in neither place is "missing". Anything else (a slow answer, a
          // hiccup) stops here and is tried again, instead of being written off.
          if (await headObject(p)) {
            const { error: noted } = await admin().from("photos_r2").upsert({ path: p, supabase_deleted: true });
            if (noted) throw new Error(`Couldn't save progress: ${noted.message}`);
            done.set(p, true);
            continue;
          }
          if (!notFound(error)) throw new Error(`Couldn't read a photo from Supabase (${error?.message ?? "no data"}). Tap the button again to carry on.`);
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
      for (let i = 0; i < old.length && Date.now() - started < ROUND; i += 100) {
        const batch: string[] = [];
        // never delete the only copy: make sure each photo is really in Cloudflare (copy it again if not)
        for (const p of old.slice(i, i + 100)) {
          if (Date.now() - started > ROUND) break;
          if (await headObject(p)) { batch.push(p); continue; }
          const { data } = await admin().storage.from(BUCKET).download(p);
          if (!data) {
            // in neither place: nothing to delete. Note it, so the clean-up can finish ("check" lists it)
            await admin().from("photos_r2").update({ supabase_deleted: true }).eq("path", p);
            done.set(p, true);
            continue;
          }
          await putObject(p, data, data.type || "application/octet-stream");
          if (await headObject(p)) batch.push(p);
        }
        if (!batch.length) continue;
        const { error: rm } = await admin().storage.from(BUCKET).remove(batch);
        if (rm) throw new Error(`Couldn't delete the old copies: ${rm.message}`);
        const { error: noted } = await admin().from("photos_r2").update({ supabase_deleted: true }).in("path", batch);
        if (noted) throw new Error(`Couldn't save progress: ${noted.message}`);
        batch.forEach((p) => done.set(p, true)); n += batch.length;
      }
      return json({ configured: true, cleaned: n, ...counts(paths, done, []) });
    }

    // is it really there? `from`: carry on where the last round stopped
    const verify = async (list: string[]) => {
      const lost: string[] = [];
      let repaired = 0, checked = 0;
      for (let i = 0; i < list.length; i += 10) {
        if (Date.now() - started > ROUND) break;
        await Promise.all(list.slice(i, i + 10).map(async (p) => {
          if (await headObject(p)) return;
          const { data } = await admin().storage.from(BUCKET).download(p); // the Supabase copy, if it's still there
          if (data) { await putObject(p, data, data.type || "application/octet-stream"); repaired++; }
          else lost.push(p);
        }));
        checked = Math.min(list.length, i + 10);
      }
      return { lost, repaired, checked };
    };

    if (step === "check") {
      const inCloud = paths.filter((p) => done.has(p));
      const v = await verify(inCloud.slice(from));
      const checked = from + v.checked;
      return json({ configured: true, checked, toCheck: inCloud.length, finished: checked >= inCloud.length, repaired: v.repaired, lost: await whose(v.lost), ...counts(paths, done, []) });
    }

    if (step === "forget") {
      // the photos "check" found gone: make sure they really are, then point their pieces elsewhere
      const asked = (Array.isArray(lostPaths) ? lostPaths : []).filter((p) => typeof p === "string" && paths.includes(p)).slice(0, 500);
      const v = await verify(asked);
      const fixed = await forget(v.lost);
      return json({ configured: true, checked: v.checked, toCheck: asked.length, finished: true, repaired: v.repaired, lost: await whose(v.lost), fixed, ...counts(paths, done, []) });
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

const notFound = (e: unknown) => {
  const x = e as { message?: string; status?: number; statusCode?: string | number; originalError?: { status?: number } } | null;
  const code = Number(x?.status ?? x?.statusCode ?? x?.originalError?.status);
  return code === 404 || code === 400 || /not.?found/i.test(x?.message ?? "");
};

type Lost = { path: string; kind: string; piece: string; owner: string };

/** Which piece (or design) each lost photo belongs to, and which of its photos it is. */
async function whose(lost: string[]): Promise<Lost[]> {
  if (!lost.length) return [];
  const out: Lost[] = [];
  const cols = ["image_path", "studio_path", "back_path", "original_path", "back_original_path"] as const;
  const label: Record<string, string> = { image_path: "cut-out", studio_path: "studio photo", back_path: "back side", original_path: "original photo", back_original_path: "original back photo", fabric_path: "fabric photo", detail_path: "close-up" };
  const list = lost.map((p) => `"${p}"`).join(",");
  const { data: items } = (await admin().from("items").select(`id, name, owner_id, ${cols.join(", ")}`)
    .or(cols.map((c) => `${c}.in.(${list})`).join(","))) as unknown as { data: Record<string, string>[] | null };
  const { data: designs } = await admin().from("designs").select("id, title, garment, owner_id, image_path, fabric_path, detail_path")
    .or(["image_path", "fabric_path", "detail_path"].map((c) => `${c}.in.(${list})`).join(","));
  const names = new Map<string, string>();
  const owners = [...new Set([...(items ?? []), ...((designs ?? []) as Record<string, string>[])].map((r) => r.owner_id))];
  if (owners.length) {
    const { data: ps } = await admin().from("profiles").select("id, display_name, username").in("id", owners);
    (ps ?? []).forEach((p) => names.set(p.id as string, (p.display_name || p.username || "someone") as string));
  }
  for (const it of items ?? []) {
    for (const c of cols) if (it[c] && lost.includes(it[c])) out.push({ path: it[c], kind: label[c], piece: it.name, owner: names.get(it.owner_id) ?? "" });
  }
  for (const d of (designs ?? []) as unknown as Record<string, string>[]) {
    for (const c of ["image_path", "fabric_path", "detail_path"]) if (d[c] && lost.includes(d[c])) out.push({ path: d[c], kind: c === "image_path" ? "design" : label[c], piece: `${d.title || d.garment} (design)`, owner: names.get(d.owner_id) ?? "" });
  }
  return out;
}

/** Photos gone for good: point each piece back at a photo it still has, so nothing shows broken.
 *  A lost studio photo goes back to the plain cut-out (it can be made again from the piece's page). */
async function forget(lost: string[]): Promise<number> {
  if (!lost.length) return 0;
  const gone = new Set(lost);
  const list = lost.map((p) => `"${p}"`).join(",");
  const cols = ["image_path", "studio_path", "back_path", "original_path", "back_original_path"];
  const { data: items } = await admin().from("items").select(`id, ${cols.join(", ")}`).or(cols.map((c) => `${c}.in.(${list})`).join(","));
  let fixed = 0;
  for (const it of (items ?? []) as unknown as Record<string, string | null>[]) {
    const patch: Record<string, unknown> = {};
    if (it.studio_path && gone.has(it.studio_path)) { patch.studio_path = null; patch.use_studio = false; }
    if (it.back_path && gone.has(it.back_path)) patch.back_path = null;
    if (it.original_path && gone.has(it.original_path)) patch.original_path = null;
    if (it.back_original_path && gone.has(it.back_original_path)) patch.back_original_path = null;
    if (it.image_path && gone.has(it.image_path)) {
      // the cut-out is gone: use the studio photo as the picture, if that's still there
      if (it.studio_path && !gone.has(it.studio_path)) { patch.image_path = it.studio_path; patch.studio_path = null; patch.use_studio = false; }
    }
    if (!Object.keys(patch).length) continue;
    const { error } = await admin().from("items").update(patch).eq("id", it.id as string);
    if (!error) fixed++;
  }
  const { data: designs } = await admin().from("designs").select("id, fabric_path, detail_path").or(["fabric_path", "detail_path"].map((c) => `${c}.in.(${list})`).join(","));
  for (const d of (designs ?? []) as unknown as Record<string, string | null>[]) {
    const patch: Record<string, null> = {};
    if (d.fabric_path && gone.has(d.fabric_path)) patch.fabric_path = null;
    if (d.detail_path && gone.has(d.detail_path)) patch.detail_path = null;
    if (Object.keys(patch).length && !(await admin().from("designs").update(patch).eq("id", d.id as string)).error) fixed++;
  }
  return fixed;
}
