import { isOwner, json, requestUser } from "@/lib/server/ai";
import { runChecks } from "@/lib/server/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Admin dashboard → Health check (site owner only): tries each part of the setup for real and says
// plainly what's wrong, so nothing fails quietly behind the scenes.

export async function GET(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!(await isOwner(req))) return json({ error: "Only the site owner can do this." }, 403);
  return json({ checks: await runChecks(), at: new Date().toISOString() });
}
