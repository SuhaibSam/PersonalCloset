import { admin, json } from "@/lib/server/ai";
import { notify } from "@/lib/server/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

// Site-down alerts: when the uptime check (.github/workflows/uptime.yml) sees HangTag working again
// after it failed, it calls this with CRON_SECRET, and the site owner gets "HangTag was down for…".
// (While it's down, GitHub emails the owner that the check failed.)

const iso = (v: unknown) => {
  if (typeof v !== "string" || v.length > 40) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "Not allowed" }, 401);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const since = iso(body.down_since), back = iso(body.back_at) ?? Date.now();
  if (since === null || since > back || back - since > 30 * 864e5 || back > Date.now() + 5 * 60_000) return json({ error: "down_since and back_at must be times" }, 400);

  const minutes = Math.max(1, Math.round((back - since) / 60_000));
  const took = minutes < 90 ? `${minutes} minute${minutes === 1 ? "" : "s"}` : `${Math.round(minutes / 6) / 10} hours`;
  const { data: owners } = await admin().from("profiles").select("id").eq("can_invite", true);
  const sent = await notify((owners ?? []).map((o) => o.id as string), {
    title: "HangTag is back up",
    body: `It wasn't working for about ${took}. The admin dashboard has the details.`,
    url: "/admin",
  }, `uptime:${new Date(since).toISOString()}`);
  return json({ ok: true, minutes, sent });
}
