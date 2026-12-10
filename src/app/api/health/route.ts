import { admin, aiConfigured, isOwner, json, MONTHLY_LIMIT, requestUser, serviceKeyWorks } from "@/lib/server/ai";
import { pushCheck } from "@/lib/server/push";
import { r2Check, r2Configured } from "@/lib/server/r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Me → Health check (site owner only): tries each part of the setup for real and says
// plainly what's wrong, so nothing fails quietly behind the scenes.

type Check = { name: string; ok: boolean; detail: string; optional?: boolean };

const TABLES = [
  "profiles", "items", "outfits", "friendships", "partnerships", "invites", "body_profiles", "designs",
  "ai_usage", "ai_limits", "ai_settings", "push_tokens", "push_sent", "photos_r2",
];

export async function GET(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!(await isOwner(req))) return json({ error: "Only the site owner can do this." }, 403);

  const checks: Check[] = [];
  const add = (name: string, problem: string | null, okText: string, optional = false) =>
    checks.push({ name, ok: !problem, detail: problem ?? okText, optional });

  // 1. the server's Supabase key, and that it can use every table
  const keyProblem = await serviceKeyWorks();
  add("Server access to the database", keyProblem, "The secret key works.");
  if (!keyProblem) {
    const missing: string[] = [], refused: string[] = [];
    await Promise.all(TABLES.map(async (t) => {
      const { error } = await admin().from(t).select("*", { count: "exact", head: true });
      if (!error) return;
      if (error.code === "42501") refused.push(t);
      else missing.push(t);
    }));
    add("Database tables", missing.length
      ? `Missing or out of date: ${missing.sort().join(", ")}. Run the latest supabase/schema.sql in Supabase → SQL Editor.`
      : refused.length ? `The server isn't allowed to use: ${refused.sort().join(", ")}. Run server_access.sql (or the latest schema.sql).` : null,
      `All ${TABLES.length} tables are there and usable.`);
  }

  // 2. AI
  if (!aiConfigured()) add("AI (Gemini)", "GEMINI_API_KEY isn't set in Vercel, so AI features are off.", "");
  else {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent((process.env.GEMINI_API_KEY ?? "").trim())}`).catch(() => null);
    add("AI (Gemini)", !r ? "Couldn't reach Google." : r.ok ? null : `Google refused GEMINI_API_KEY (${r.status}).`,
      `The key works. Monthly budget: ${(MONTHLY_LIMIT * 3.6725).toFixed(0)} AED.`);
  }

  // 3. photos
  if (!r2Configured()) add("Photo storage (Cloudflare)", "Not set up: photos are in Supabase (1 GB free).", "", true);
  else add("Photo storage (Cloudflare)", await r2Check(), "Cloudflare answers with these keys.");

  // 4. notifications
  add("Notifications (Firebase)", await pushCheck(), "Firebase accepts the key.", true);
  add("Update notifications", process.env.NOTIFY_SECRET?.trim() ? null : "NOTIFY_SECRET isn't set in Vercel, so new app versions aren't announced.",
    "NOTIFY_SECRET is set (it must match the GitHub secret).", true);

  return json({ checks, at: new Date().toISOString() });
}
