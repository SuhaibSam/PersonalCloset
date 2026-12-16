import { admin, json, requestUser } from "@/lib/server/ai";
import { validVital } from "@/lib/vitals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

// App speed report: page-speed measurements from signed-in people's phones (components/SpeedReporter).
// Stored without names (web_vitals has no user column), kept 30 days, read only by the owner's dashboard.

const PER_MINUTE = 60;
const recent = new Map<string, { at: number; n: number }>(); // per server instance: enough to stop a flood

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 16_000) return json({ error: "Too much at once." }, 413);
  const body = (await req.json().catch(() => null)) as { vitals?: unknown } | null;
  if (!body || !Array.isArray(body.vitals)) return json({ error: "Send { vitals: [...] }" }, 400);
  const rows = body.vitals.slice(0, 30).map(validVital).filter((v) => v !== null);

  const now = Date.now(), seen = recent.get(user.id);
  const used = seen && now - seen.at < 60_000 ? seen.n : 0;
  const take = rows.slice(0, Math.max(0, PER_MINUTE - used));
  recent.set(user.id, { at: used ? seen!.at : now, n: used + take.length });
  if (recent.size > 5000) recent.clear();
  if (!take.length) return json({ ok: true, saved: 0 });

  const { error } = await admin().from("web_vitals").insert(take);
  if (error) return json({ error: "Couldn't save." }, 500);
  return json({ ok: true, saved: take.length });
}
