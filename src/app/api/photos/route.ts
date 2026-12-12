import { BUCKET } from "@/lib/constants";
import { admin, json, requestUser } from "@/lib/server/ai";
import { inR2, ownPath, readable, signUrls } from "@/lib/server/photos";
import { copyObject, deleteObject, putObject, r2Configured, r2Ready, signedPut } from "@/lib/server/r2";

export const runtime = "nodejs";
export const maxDuration = 60;

// Photos: links to open them, places to upload them, removing and copying them.
// Every request is checked against the same rules as before: your own folder, or a shared
// piece of a friend's or your partner's ("Only me" pieces stay private).

const DAY = 86_400;
const MAX = 15_000_000;

/** Is Cloudflare set up and working? (The app uses Supabase directly until it is.) */
export async function GET() {
  // "Is Cloudflare set up?", not "is it answering right now?": once it's set up, every new photo
  // goes there. (If it's briefly down, saving shows an error to try again, instead of quietly
  // putting the photo in Supabase, where it would be missed.)
  return json({ r2: r2Configured() });
}

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  const token = req.headers.get("authorization")!.replace(/^Bearer\s+/i, "");
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  try {
    switch (body.action) {
      case "sign": {
        const paths = Array.isArray(body.paths) ? [...new Set(body.paths.filter((p): p is string => typeof p === "string"))].slice(0, 500) : [];
        if (!paths.length) return json({ urls: {} });
        const ok = await readable(token, paths);
        return json({ urls: await signUrls(ok, DAY), seconds: DAY });
      }

      case "upload": {
        if (!(await r2Ready())) return json({ error: "Cloudflare isn't working right now. Try again in a minute." }, 409);
        const path = String(body.path ?? ""), type = String(body.type ?? ""), size = Number(body.size);
        if (!ownPath(user.id, path)) return json({ error: "Not allowed" }, 403);
        if (!/^image\/(jpeg|png|webp|gif|avif|heic|heif)$/.test(type) || !Number.isInteger(size) || size <= 0 || size > MAX) return json({ error: "Send a photo under 15 MB." }, 400);
        const { data: me } = await admin().from("profiles").select("approved").eq("id", user.id).maybeSingle();
        if (!me || (me as { approved?: boolean }).approved !== true) return json({ error: "Join with an invite code first." }, 403);
        // note where it lives BEFORE handing out the upload link: a photo in Cloudflare that
        // isn't noted here would be looked for in Supabase and show as broken
        // (a new photo goes straight to Cloudflare: there's no Supabase copy to clean up later)
        const { error: noted } = await admin().from("photos_r2").upsert({ path, supabase_deleted: true }, { onConflict: "path", ignoreDuplicates: true });
        if (noted) throw new Error(`Couldn't save where the photo lives: ${noted.message}`);
        const url = await signedPut(path, type, size);
        return json({ url });
      }

      case "remove": {
        const paths = Array.isArray(body.paths) ? body.paths.filter((p): p is string => typeof p === "string").slice(0, 50) : [];
        if (paths.some((p) => !ownPath(user.id, p))) return json({ error: "Not allowed" }, 403);
        const there = await inR2(paths);
        await Promise.all([...there].map((p) => deleteObject(p)));
        if (there.size) {
          const { error: gone } = await admin().from("photos_r2").delete().in("path", [...there]);
          if (gone) console.error("photos_r2 delete", gone.message);
        }
        if (paths.length) await admin().storage.from(BUCKET).remove(paths);
        return json({ ok: true });
      }

      case "copy": {
        const from = String(body.from ?? ""), to = String(body.to ?? "");
        if (!ownPath(user.id, from) || !ownPath(user.id, to)) return json({ error: "Not allowed" }, 403);
        if (!r2Configured()) {
          const { error } = await admin().storage.from(BUCKET).copy(from, to);
          return error ? json({ error: error.message }, 500) : json({ ok: true });
        }
        if (!(await r2Ready())) return json({ error: "Cloudflare isn't working right now. Try again in a minute." }, 409);
        if ((await inR2([from])).has(from)) await copyObject(from, to);
        else {
          const { data, error } = await admin().storage.from(BUCKET).download(from);
          if (error || !data) return json({ error: "Couldn't open the picture." }, 404);
          await putObject(to, data, data.type || "image/png");
        }
        const { error: noted } = await admin().from("photos_r2").upsert({ path: to, supabase_deleted: true }, { onConflict: "path", ignoreDuplicates: true });
        if (noted) throw new Error(`Couldn't save where the photo lives: ${noted.message}`);
        return json({ ok: true });
      }
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
}
