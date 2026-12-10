import { admin, aiConfigured, allowanceFor, json, MONTHLY_LIMIT, requestUser, spentThisMonth, spentThisMonthBy } from "@/lib/server/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Is AI available to you, and how much is left? Signed-in members only. Shows whichever is
 * tighter: the site's monthly budget, or your own allowance. The site owner also gets the
 * whole budget (for Me → AI budget).
 */
export async function GET(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ enabled: false, error: "Sign in first." }, 401);
  if (!aiConfigured()) return json({ enabled: false });
  try {
    const [spent, allowance, { data: me }] = await Promise.all([
      spentThisMonth(), allowanceFor(user.id),
      admin().from("profiles").select("can_invite").eq("id", user.id).maybeSingle(),
    ]);
    const site = { spent, limit: MONTHLY_LIMIT };
    let shown = site, personal = false;
    if (allowance !== null) {
      const mine = await spentThisMonthBy(user.id);
      if (allowance - mine < MONTHLY_LIMIT - spent) { shown = { spent: mine, limit: allowance }; personal = true; }
    }
    return json({
      enabled: shown.spent < shown.limit, spent: shown.spent, limit: shown.limit, personal,
      ...((me as { can_invite?: boolean } | null)?.can_invite ? { site } : {}),
    });
  } catch (e) {
    return json({ enabled: false, error: (e as Error).message });
  }
}
