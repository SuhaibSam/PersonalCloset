import { admin, json, requestUser } from "@/lib/server/ai";
import { authUrl, backupFile, backupManifest, DriveGone, driveConfigured, makeState, revoke, runBackup, unseal, type BackupRow } from "@/lib/server/drive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Me → Back up and restore → Automatic backups to Google Drive (each person's own, if they want).
//   GET:  is it on, when was the last backup
//   POST: connect | run (one batch of "Back up now") | pause | resume | disconnect
//         manifest | file (Restore from Google Drive: the backup's list, then each photo)

async function status(userId: string) {
  const { data: row } = await admin().from("drive_backups").select("enabled, email, last_done_at, last_error, state").eq("user_id", userId).maybeSingle<BackupRow>();
  if (!row) return { configured: driveConfigured(), connected: false };
  const copied = Object.keys(row.state?.files ?? {}).length;
  return { configured: driveConfigured(), connected: true, enabled: row.enabled, email: row.email, last_done_at: row.last_done_at, last_error: row.last_error, copied };
}

export async function GET(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  return json(await status(user.id));
}

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!driveConfigured()) return json({ error: "Backups to Google Drive aren't set up on this site yet." }, 409);
  const { action, app, id } = (await req.json().catch(() => ({}))) as { action?: string; app?: boolean; id?: string };
  const db = admin();
  try {
    switch (action) {
      case "connect": {
        const { data: me } = await db.from("profiles").select("approved").eq("id", user.id).maybeSingle();
        if (!me || (me as { approved?: boolean }).approved !== true) return json({ error: "Join with an invite code first." }, 403);
        return json({ url: authUrl(new URL(req.url).origin, makeState(user.id, Boolean(app))) });
      }
      case "run": {
        const p = await runBackup(user.id, Date.now() + 9_000, true); // short rounds: the count on screen keeps moving
        return json({ ...p, ...(await status(user.id)) });
      }
      case "pause":
      case "resume": {
        await db.from("drive_backups").update({ enabled: action === "resume", ...(action === "resume" ? { last_error: null } : {}) }).eq("user_id", user.id);
        return json(await status(user.id));
      }
      case "manifest": {
        const m = await backupManifest(user.id);
        return m ? json(m) : json({ error: "There's no HangTag backup in this Google Drive yet." }, 404);
      }
      case "file": {
        if (!id || !/^[\w-]{10,200}$/.test(id)) return json({ error: "Bad request" }, 400);
        const f = await backupFile(user.id, id);
        if (!f) return json({ error: "That file isn't in the backup any more." }, 404);
        return new Response(new Uint8Array(f.data), { headers: { "content-type": f.type, "cache-control": "no-store" } });
      }
      case "disconnect": {
        const { data: row } = await db.from("drive_backups").select("token").eq("user_id", user.id).maybeSingle();
        const refresh = row?.token ? unseal(row.token as string) : null;
        if (refresh) await revoke(refresh);
        await db.from("drive_backups").delete().eq("user_id", user.id);
        return json(await status(user.id));
      }
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message, gone: e instanceof DriveGone, ...(await status(user.id)) }, e instanceof DriveGone ? 409 : 500);
  }
}
