import { admin, budgetState, isOwner, json, requestUser } from "@/lib/server/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Admin dashboard → AI budget (site owner only): the wallet that mirrors your Google AI Studio credits.
//   { action: "topup", amount_aed, date? }   a top-up you made in AI Studio (date: YYYY-MM-DD, default today)
//   { action: "correct", balance_aed }       set the balance to what AI Studio shows
//   { action: "remove", id }                 undo an entry made by mistake

const RATE = 3.6725; // AED per USD

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!(await isOwner(req))) return json({ error: "Only the site owner can do this." }, 403);
  const body = await req.json().catch(() => ({})) as { action?: string; amount_aed?: number; balance_aed?: number; date?: string; id?: number };
  const db = admin();
  try {
    if (body.action === "topup") {
      const aed = Number(body.amount_aed);
      if (!Number.isFinite(aed) || aed <= 0 || aed > 100000) return json({ error: "Enter the amount you added, in AED." }, 400);
      let at = new Date();
      if (body.date) {
        const d = new Date(`${body.date}T12:00:00Z`);
        const yearAgo = Date.now() - 366 * 86_400_000;
        if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 86_400_000 || d.getTime() < yearAgo) return json({ error: "Pick a date in the last 12 months." }, 400);
        at = d.getTime() > Date.now() ? new Date() : d;
      }
      const { error } = await db.from("ai_wallet").insert({ amount_usd: aed / RATE, kind: "topup", created_at: at.toISOString(), created_by: user.id });
      if (error) throw error;
    } else if (body.action === "correct") {
      const aed = Number(body.balance_aed);
      if (!Number.isFinite(aed) || aed < 0 || aed > 100000) return json({ error: "Enter the balance AI Studio shows, in AED." }, 400);
      const st = await budgetState();
      if (!st.wallet) return json({ error: "Add a top-up first." }, 400);
      const diff = aed / RATE - st.wallet.balance;
      if (Math.abs(diff) > 0.0001) {
        const { error } = await db.from("ai_wallet").insert({ amount_usd: diff, kind: "correction", created_by: user.id });
        if (error) throw error;
      }
    } else if (body.action === "remove") {
      const { error } = await db.from("ai_wallet").delete().eq("id", Number(body.id));
      if (error) throw error;
    } else {
      return json({ error: "Unknown action." }, 400);
    }
    return json({ ok: true });
  } catch (e) {
    const msg = (e as { message?: string }).message ?? String(e);
    return json({ error: /ai_wallet/.test(msg) ? "Run supabase/ai_wallet.sql in Supabase → SQL Editor first." : msg }, 500);
  }
}
