import { aiConfigured, budgetOf, budgetState, isOwner, json, MONTHLY_LIMIT, requestUser, serviceKeyWorks } from "@/lib/server/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Is AI available to you, and how much is left? Signed-in members only. Shows what you can
 * use: your own allowance (with anything saved up), or, with no limit, the shared part: the
 * wallet (or month's budget) after everyone's allowances. The site owner also gets the whole
 * picture for the admin dashboard's AI budget.
 */
export async function GET(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ enabled: false, error: "Sign in first." }, 401);
  if (!aiConfigured()) return json({ enabled: false });
  try {
    const [st, owner] = await Promise.all([budgetState(), isOwner(req)]);
    const b = budgetOf(st, user.id);
    return json({
      enabled: b.left > 0.0005, spent: b.spent, limit: b.limit, left: b.left, carried: b.carried, personal: b.personal,
      ...(owner ? {
        site: {
          mode: st.mode, spent: st.total, limit: MONTHLY_LIMIT, reserved: st.reserved,
          wallet: st.wallet, pool: st.pool,
          people: Object.fromEntries([...st.people].map(([id, p]) => [id, { available: p.available, carried: p.carried }])),
        },
        keyProblem: await serviceKeyWorks(),
      } : {}),
    });
  } catch (e) {
    return json({ enabled: false, error: (e as Error).message });
  }
}
