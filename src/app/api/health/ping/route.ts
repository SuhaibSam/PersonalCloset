import { admin } from "@/lib/server/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

// Site-down alerts: GitHub checks this every 15 minutes (.github/workflows/uptime.yml).
// Answers 200 when the website and the database both work, 503 when the database doesn't.
// Open to anyone, so it says nothing beyond "ok" and how long the database took.

const NO_STORE = { "cache-control": "no-store" };

export async function GET() {
  const started = Date.now();
  try {
    const { error } = await admin().from("profiles").select("id", { head: true }).limit(1).abortSignal(AbortSignal.timeout(8000));
    if (error) throw new Error("db");
    return Response.json({ ok: true, ms: Date.now() - started }, { headers: NO_STORE });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: NO_STORE });
  }
}
