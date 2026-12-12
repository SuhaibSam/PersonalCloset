import { admin, json, requestUser } from "@/lib/server/ai";
import { logError, normalise, type ErrorKind } from "@/lib/server/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Error reports from people's phones (lib/errorReports.ts sends them quietly). Signed-in only;
// a few per request; the same problem from the same person is counted, not stored again.

const KINDS: ErrorKind[] = ["crash", "error", "photo"];
/** Kinds of problem kept per person: plenty for real problems, and stops anyone filling the table. */
const PER_PERSON = 200;
const clip = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.slice(0, n) : null);

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ ok: false }, 401);
  const body = await req.json().catch(() => null) as { app?: unknown; reports?: unknown } | null;
  const list = Array.isArray(body?.reports) ? body.reports.slice(0, 10) : [];
  const app = clip(body?.app, 200);
  if (!list.length) return json({ ok: true });
  const { count } = await admin().from("error_reports").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  if ((count ?? 0) >= PER_PERSON) return json({ ok: true, full: true });
  for (const r of list as Record<string, unknown>[]) {
    const kind = KINDS.find((k) => k === r.kind);
    const message = clip(r.message, 500);
    if (!kind || !message) continue;
    const where = clip(r.where, 200) ?? "";
    await logError({
      fingerprint: `${kind}:${normalise(message)}:${normalise(where)}`,
      userId: user.id, kind, message,
      detail: clip(r.detail, 4000), page: clip(r.page, 300), app,
      count: Math.max(1, Math.min(100, Number(r.count) || 1)),
    });
  }
  return json({ ok: true });
}
