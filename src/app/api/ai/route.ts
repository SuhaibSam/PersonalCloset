import { aiConfigured, MONTHLY_LIMIT, spentThisMonth } from "@/lib/server/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Is AI available, and how much of this month's budget is left? */
export async function GET() {
  if (!aiConfigured()) return Response.json({ enabled: false });
  try {
    const spent = await spentThisMonth();
    return Response.json({ enabled: spent < MONTHLY_LIMIT, spent, limit: MONTHLY_LIMIT });
  } catch (e: any) {
    return Response.json({ enabled: false, error: e?.message });
  }
}
