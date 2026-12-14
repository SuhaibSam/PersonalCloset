import { BUCKET } from "@/lib/constants";
import { admin, json, requestUser } from "@/lib/server/ai";
import { revoke, unseal } from "@/lib/server/drive";
import { deleteObject, listObjects, r2Configured } from "@/lib/server/r2";
import { logServerError } from "@/lib/server/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Me → Delete my account: removes everything about the person, for good.
//  1. their account, which removes their profile and everything linked to it: clothes,
//     outfits, designs, measurements, friends, polls, votes, feedback, notifications and backups
//  2. every photo and file they own, in Supabase Storage and in Cloudflare
//  3. their Google Drive link (the permission is handed back to Google; the backup files in
//     their own Drive stay theirs)
// AI spending records stay, without their name, so the monthly budget still adds up.
// The site owner can't delete their own account here (someone has to run HangTag).

const CONFIRM = "DELETE";

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  const body = await req.json().catch(() => ({})) as { confirm?: string };
  if (String(body.confirm ?? "").trim().toUpperCase() !== CONFIRM) return json({ error: `Type ${CONFIRM} to confirm.` }, 400);

  const db = admin();
  const { data: me } = await db.from("profiles").select("can_invite").eq("id", user.id).maybeSingle();
  if (me?.can_invite) return json({ error: "You run HangTag, so your account can't be deleted here. It would leave everyone without an owner." }, 403);

  const problems: string[] = [];

  // 1. their Google Drive link (handed back to Google once the account is gone)
  const { data: drive } = await db.from("drive_backups").select("token").eq("user_id", user.id).maybeSingle();
  const refresh = drive?.token ? unseal(drive.token as string) : null;

  // 2. find their files first (afterwards there's nothing left to say whose they were)
  let names: string[] = [], keys: string[] = [];
  try {
    const { data: files, error } = await db.rpc("account_files", { uid: user.id });
    if (error) throw new Error(error.message);
    names = ((files ?? []) as unknown[]).map((f) => (typeof f === "string" ? f : String(Object.values(f as object)[0])));
  } catch (e) { problems.push(`Supabase files: ${(e as Error).message}`); }
  if (r2Configured()) {
    try { keys = [...await listObjects(`${user.id}/`), ...await listObjects(`feedback/${user.id}/`)].map((o) => o.key); }
    catch (e) { problems.push(`Cloudflare files: ${(e as Error).message}`); }
  }

  // 3. the account itself (and, through it, everything else). If this fails, nothing is lost.
  const { error: gone } = await db.auth.admin.deleteUser(user.id);
  if (gone) {
    await logServerError("Delete account", gone);
    return json({ error: `Your account couldn't be deleted: ${gone.message}. Nothing was removed. Please try again.` }, 500);
  }

  // 4. then the Drive permission and the files
  if (refresh) await revoke(refresh).catch((e) => problems.push(`Drive: ${(e as Error).message}`));
  try {
    for (let i = 0; i < names.length; i += 100) {
      const { error: rm } = await db.storage.from(BUCKET).remove(names.slice(i, i + 100));
      if (rm) throw new Error(rm.message);
    }
  } catch (e) { problems.push(`Supabase files: ${(e as Error).message}`); }
  try {
    for (let i = 0; i < keys.length; i += 8) await Promise.all(keys.slice(i, i + 8).map(deleteObject));
    if (keys.length) await db.from("photos_r2").delete().like("path", `${user.id}/%`);
  } catch (e) { problems.push(`Cloudflare files: ${(e as Error).message}`); }

  // left-over files can't be traced back to anyone, but the owner should tidy them
  if (problems.length) await logServerError("Delete account (files left behind)", new Error(problems.join("; ")));
  return json({ ok: true });
}
