import { BUCKET } from "@/lib/constants";
import { admin, json, requestUser } from "@/lib/server/ai";

// Photos shared to the HangTag Android app ("Share → HangTag").
// The app uploads them here under a random one-time code, then opens /share?inbox=<code>;
// the signed-in page collects them and they're deleted. Unclaimed photos are removed after an hour.

export const runtime = "nodejs";
export const maxDuration = 30;

const CODE = /^[a-f0-9]{32}$/;
const MAX_BYTES = 4_000_000;
const HOUR = 3_600_000;
// Kept under a "nobody" folder: the storage rules read the first folder as a person's id,
// and no one is this id, so nobody can read shares except through this route.
const ROOT = "00000000-0000-0000-0000-000000000000/inbox";
const folder = (code: string) => `${ROOT}/${code}`;
const age = (f: { created_at: string | null }) => (f.created_at ? Date.now() - new Date(f.created_at).getTime() : 0);

/** Remove shares nobody collected within an hour. */
async function sweep() {
  const store = admin().storage.from(BUCKET);
  const { data: codes } = await store.list(ROOT, { limit: 50 });
  for (const c of codes ?? []) {
    const { data: files } = await store.list(folder(c.name), { limit: 20 });
    const old = (files ?? []).filter((f) => age(f) > HOUR);
    if (old.length) await store.remove(old.map((f) => `${folder(c.name)}/${f.name}`));
  }
}

/** The app uploads one photo at a time: code, index (0–9) and the photo. */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const code = String(form.get("code") ?? "");
    const index = Number(form.get("index"));
    const file = form.get("photo");
    if (!CODE.test(code) || !Number.isInteger(index) || index < 0 || index > 9) return json({ error: "Bad request." }, 400);
    if (!(file instanceof Blob) || !file.size || file.size > MAX_BYTES || !/^image\//.test(file.type)) return json({ error: "Send a photo under 4 MB." }, 400);
    const { error } = await admin().storage.from(BUCKET).upload(`${folder(code)}/${index}.jpg`, file, { contentType: file.type, upsert: true });
    if (error) return json({ error: error.message }, 500);
    if (index === 0) sweep().catch(() => {});
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
}

/** The signed-in page collects the photos: short-lived links to download them. */
export async function GET(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  const code = new URL(req.url).searchParams.get("code") ?? "";
  if (!CODE.test(code)) return json({ error: "Bad request." }, 400);
  const store = admin().storage.from(BUCKET);
  const { data: files } = await store.list(folder(code), { limit: 10, sortBy: { column: "name", order: "asc" } });
  const paths = (files ?? []).filter((f) => age(f) < HOUR).map((f) => `${folder(code)}/${f.name}`);
  if (!paths.length) return json({ urls: [] });
  const { data, error } = await store.createSignedUrls(paths, 600);
  if (error) return json({ error: error.message }, 500);
  return json({ urls: (data ?? []).map((d) => d.signedUrl).filter(Boolean) });
}

/** Once collected, the photos are deleted. */
export async function DELETE(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  const code = new URL(req.url).searchParams.get("code") ?? "";
  if (!CODE.test(code)) return json({ error: "Bad request." }, 400);
  const store = admin().storage.from(BUCKET);
  const { data: files } = await store.list(folder(code), { limit: 10 });
  if (files?.length) await store.remove(files.map((f) => `${folder(code)}/${f.name}`));
  return json({ ok: true });
}
