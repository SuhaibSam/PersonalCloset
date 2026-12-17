import { admin, isOwner, json, requestUser } from "@/lib/server/ai";
import { backupDatabase, listBackups, restoreMissing, validBackupKey } from "@/lib/server/dbBackup";
import { signedGet } from "@/lib/server/r2";
import { logServerError } from "@/lib/server/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin dashboard → Database backups: the list, a download link, "back up now", and
// "bring back what's missing" from one night's copy. Site owner only.

async function guard(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!(await isOwner(req))) return json({ error: "Only the site owner can do this." }, 403);
  return null;
}

export async function GET(req: Request) {
  const no = await guard(req);
  if (no) return no;
  try { return json({ backups: await listBackups() }); }
  catch (e) { return json({ error: (e as Error).message }, 500); }
}

export async function POST(req: Request) {
  const no = await guard(req);
  if (no) return no;
  const body = (await req.json().catch(() => ({}))) as { action?: string; key?: unknown; username?: unknown };
  try {
    if (body.action === "now") {
      const r = await backupDatabase();
      return json({ ok: true, rows: r.rows, bytes: r.bytes, problems: r.problems });
    }
    if (!validBackupKey(body.key)) return json({ error: "Pick a backup." }, 400);
    if (body.action === "download") return json({ url: await signedGet(body.key, 300) });
    if (body.action === "restore") {
      let only: string | null = null;
      if (body.username !== undefined && body.username !== null && body.username !== "") {
        const name = String(body.username).trim().replace(/^@/, "").toLowerCase();
        if (!/^[a-z0-9_]{3,24}$/.test(name)) return json({ error: "That isn't a username." }, 400);
        const { data } = await admin().from("profiles").select("id").eq("username", name).maybeSingle();
        if (!data) return json({ error: `No one is called @${name} now. Restoring everyone brings back deleted accounts' data only if the account still exists.` }, 404);
        only = data.id as string;
      }
      return json({ ok: true, ...(await restoreMissing(body.key, only)) });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    await logServerError(`Database backup (${body.action})`, e);
    return json({ error: (e as Error).message }, 500);
  }
}
