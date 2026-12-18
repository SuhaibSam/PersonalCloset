import "server-only";
import { admin, aiConfigured, MONTHLY_LIMIT, serviceKeyWorks } from "./ai";
import { pushCheck } from "./push";
import { r2Check, r2Configured } from "./r2";
import { driveConfigured } from "./drive";

// The setup checks behind Admin dashboard → Health check, also run every evening by the daily job, which
// notifies the site owner when something is wrong.

export type Check = { name: string; ok: boolean; detail: string; optional?: boolean };

const TABLES = [
  "profiles", "items", "outfits", "friendships", "partnerships", "invites", "body_profiles", "designs",
  "ai_usage", "ai_limits", "ai_settings", "ai_wallet", "push_tokens", "push_sent", "photos_r2", "outfit_wears", "drive_backups", "user_prefs", "feedback", "error_reports", "polls", "poll_options", "poll_voters", "poll_votes", "wear_log", "wear_selfies", "web_vitals", "item_repairs", "hijab_styles", "outfit_styles",
];

export async function runChecks(): Promise<Check[]> {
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
      ? `Missing or out of date: ${missing.sort().join(", ")}. Run the latest supabase/schema.sql (or the newest .sql file in supabase/) in Supabase → SQL Editor.`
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

  // 4. automatic backups (optional)
  add("Google Drive backups", driveConfigured() ? null : "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET aren't set in Vercel, so automatic backups to Google Drive are off.",
    "Set up. People can turn them on in Me → Back up and restore.", true);
  add("Daily job", process.env.CRON_SECRET?.trim() ? null : "CRON_SECRET isn't set in Vercel, so the evening reminders, alerts and backups don't run.",
    "CRON_SECRET is set.", true);

  // 5. notifications
  add("Notifications (Firebase)", await pushCheck(), "Firebase accepts the key.", true);
  add("Update notifications", process.env.NOTIFY_SECRET?.trim() ? null : "NOTIFY_SECRET isn't set in Vercel, so new app versions aren't announced.",
    "NOTIFY_SECRET is set (it must match the GitHub secret).", true);

  return checks;
}
