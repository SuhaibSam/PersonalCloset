import { json } from "@/lib/server/ai";
import { notify } from "@/lib/server/push";

export const runtime = "nodejs";
export const maxDuration = 60;

// Called by the GitHub "Android app" workflow once a new HangTag.apk is attached to a release:
// tells everyone with the app that an update is ready. Protected by NOTIFY_SECRET (set the same
// value in Vercel and as a GitHub secret).
export async function POST(req: Request) {
  const secret = process.env.NOTIFY_SECRET;
  if (!secret || req.headers.get("x-notify-secret") !== secret) return json({ error: "Not allowed" }, 403);
  const { version } = (await req.json().catch(() => ({}))) as { version?: string };
  if (!version || !/^[\w.-]{1,20}$/.test(version)) return json({ error: "Bad version" }, 400);
  const sent = await notify("everyone", {
    title: "HangTag update",
    body: `Version ${version} is ready. Tap to update.`,
    url: "/settings#app",
  }, `release:${version}`);
  return json({ sent });
}
