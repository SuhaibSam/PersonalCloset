import { admin, json, requestUser } from "@/lib/server/ai";
import { notify } from "@/lib/server/push";
import { logServerError, ownerIds } from "@/lib/server/reports";
import { saveScreenshot } from "@/lib/server/screenshots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Me → Send feedback: saves it (with an optional screenshot) and tells the site owner.

const KINDS = ["problem", "idea", "other"] as const;
const PER_DAY = 10;
const MAX_SHOT = 4 * 1024 * 1024;

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  const form = await req.formData().catch(() => null);
  if (!form) return json({ error: "Couldn't read that." }, 400);

  const message = String(form.get("message") ?? "").trim().slice(0, 2000);
  const kind = KINDS.find((k) => k === form.get("kind")) ?? "other";
  const page = String(form.get("page") ?? "").slice(0, 300) || null;
  const app = String(form.get("app") ?? "").slice(0, 200) || null;
  const shot = form.get("screenshot");
  if (!message) return json({ error: "Write a few words first." }, 400);
  if (shot instanceof Blob && shot.size > 0) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(shot.type)) return json({ error: "That screenshot isn't a picture HangTag can use. Try a JPEG or PNG." }, 400);
    if (shot.size > MAX_SHOT) return json({ error: "That screenshot is too big. Try a smaller one." }, 400);
  }

  const db = admin();
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await db.from("feedback").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", since);
  if ((count ?? 0) >= PER_DAY) return json({ error: "That's a lot of feedback for one day. Thank you! Try again tomorrow." }, 429);

  const { data: row, error } = await db.from("feedback").insert({ user_id: user.id, kind, message, page, app }).select("id").single();
  if (error || !row) return json({ error: `Couldn't send it: ${error?.message ?? "unknown"}` }, 500);

  let shotFailed = false;
  if (shot instanceof Blob && shot.size) {
    try {
      const path = await saveScreenshot(user.id, row.id as number, shot);
      await db.from("feedback").update({ screenshot: path }).eq("id", row.id);
    } catch (e) { shotFailed = true; await logServerError("Feedback screenshot", e); }
  }

  // tell the owner straight away (not about their own)
  const owners = (await ownerIds()).filter((id) => id !== user.id);
  if (owners.length) {
    const { data: me } = await db.from("profiles").select("display_name, username").eq("id", user.id).maybeSingle();
    const who = (me?.display_name as string) || (me?.username as string) || "Someone";
    const what = kind === "problem" ? "reported a problem" : kind === "idea" ? "has an idea" : "sent feedback";
    await notify(owners, { title: `${who} ${what}`, body: message.slice(0, 140), url: "/admin?tab=feedback" }, `feedback:${row.id}`)
      .catch((e) => logServerError("Feedback notification", e));
  }
  return json({ ok: true, id: row.id, shotFailed });
}
