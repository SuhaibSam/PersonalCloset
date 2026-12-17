import { admin, budgetState, isOwner, json, MONTHLY_LIMIT, requestUser } from "@/lib/server/ai";
import { notify } from "@/lib/server/push";
import { listBackups } from "@/lib/server/dbBackup";
import { latestChecks, latestUptime, type Checks, type Uptime } from "@/lib/server/checks";
import { planLimits, type Limit } from "@/lib/server/limits";
import { deleteScreenshot, screenshotUrl } from "@/lib/server/screenshots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// The site owner's dashboard (Me → Admin dashboard): everyone at a glance, feedback, and
// problems on people's phones and in the server's jobs. Owner only.

export type AdminPerson = {
  id: string; name: string; username: string; joined: string; owner: boolean; approved: boolean;
  lastSeen: string | null; app: string | null; tz: string | null;
  items: number; outfits: number; notifications: boolean;
  ai: { spent: number; allowance: number | null };
  drive: { on: boolean; lastDone: string | null; error: string | null } | null;
};
export type AdminFeedback = {
  id: number; userId: string; name: string; kind: string; message: string; page: string | null; app: string | null;
  screenshot: string | null; status: "new" | "seen" | "done"; reply: string | null; repliedAt: string | null; createdAt: string;
};
export type AdminError = {
  id: number; fingerprint: string; userId: string | null; name: string | null; kind: string; message: string;
  detail: string | null; page: string | null; app: string | null; count: number; firstSeen: string; lastSeen: string; resolvedAt: string | null;
};
export type Speed = {
  overall: { metric: string; p75: number; n: number }[];
  pages: { page: string; metric: string; p75: number; n: number }[];
  phones: { device: string; p75: number; n: number }[];
};
export type AdminData = {
  people: AdminPerson[]; feedback: AdminFeedback[]; errors: AdminError[];
  totals: { photos: number; invitesOpen: number; aiSpent: number; aiLeft: number | null; aiMode: "wallet" | "monthly" };
  limits: Limit[]; limitProblems: string[]; checks: Checks | null;
  uptime: Uptime | null; speed: Speed | null; lastDbBackup: string | null | undefined; // undefined: couldn't check
  at: string;
};

async function guard(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  if (!(await isOwner(req))) return json({ error: "Only the site owner can see this." }, 403);
  return null;
}

export async function GET(req: Request) {
  const no = await guard(req);
  if (no) return no;
  const db = admin();
  const [profiles, prefs, tokens, drives, feedback, errors, photos, invites, budget] = await Promise.all([
    db.from("profiles").select("id, username, display_name, created_at, approved, can_invite").order("created_at"),
    db.from("user_prefs").select("user_id, tz, last_seen, app"),
    db.from("push_tokens").select("user_id"),
    db.from("drive_backups").select("user_id, enabled, last_done_at, last_error"),
    db.from("feedback").select("*").order("created_at", { ascending: false }).limit(150),
    db.from("error_reports").select("*").order("last_seen", { ascending: false }).limit(400),
    db.from("photos_r2").select("path", { count: "exact", head: true }),
    db.from("invites").select("code", { count: "exact", head: true }).is("used_by", null).gt("expires_at", new Date().toISOString()),
    budgetState().catch(() => null),
  ]);
  const [plan, checks, uptime, speed, backups] = await Promise.all([
    planLimits().catch((e) => ({ limits: [] as Limit[], problems: [(e as Error).message] })),
    latestChecks().catch(() => null),
    latestUptime().catch(() => null),
    db.rpc("speed_report", { days: 7 }).then(({ data, error }) => (error ? null : (data as Speed)), () => null),
    listBackups().catch(() => null),
  ]);
  if (profiles.error) return json({ error: `Couldn't read people: ${profiles.error.message}` }, 500);

  const people = (profiles.data ?? []) as { id: string; username: string; display_name: string; created_at: string; approved: boolean | null; can_invite: boolean | null }[];
  const nameOf = new Map(people.map((p) => [p.id, p.display_name || p.username]));
  const prefOf = new Map(((prefs.data ?? []) as { user_id: string; tz: string | null; last_seen: string | null; app: string | null }[]).map((p) => [p.user_id, p]));
  const pushed = new Set((tokens.data ?? []).map((t) => t.user_id as string));
  const driveOf = new Map(((drives.data ?? []) as { user_id: string; enabled: boolean; last_done_at: string | null; last_error: string | null }[]).map((d) => [d.user_id, d]));

  // clothes and outfits per person (counted, not fetched)
  const counts = await Promise.all(people.map(async (p) => {
    const [i, o] = await Promise.all([
      db.from("items").select("id", { count: "exact", head: true }).eq("owner_id", p.id).is("deleted_at", null),
      db.from("outfits").select("id", { count: "exact", head: true }).eq("owner_id", p.id).is("deleted_at", null),
    ]);
    return [i.count ?? 0, o.count ?? 0];
  }));

  const out: AdminData = {
    people: people.map((p, n) => {
      const pref = prefOf.get(p.id), d = driveOf.get(p.id), b = budget?.people.get(p.id);
      return {
        id: p.id, name: p.display_name || p.username, username: p.username, joined: p.created_at,
        owner: Boolean(p.can_invite), approved: p.approved !== false,
        lastSeen: pref?.last_seen ?? null, app: pref?.app ?? null, tz: pref?.tz ?? null,
        items: counts[n][0], outfits: counts[n][1], notifications: pushed.has(p.id),
        ai: { spent: b?.spentMonth ?? 0, allowance: b ? b.allowance : null },
        drive: d ? { on: d.enabled, lastDone: d.last_done_at, error: d.last_error } : null,
      };
    }),
    feedback: await Promise.all(((feedback.data ?? []) as Record<string, unknown>[]).map(async (f) => ({
      id: f.id as number, userId: f.user_id as string, name: nameOf.get(f.user_id as string) ?? "Someone",
      kind: f.kind as string, message: f.message as string, page: f.page as string | null, app: f.app as string | null,
      screenshot: f.screenshot ? await screenshotUrl(f.screenshot as string).catch(() => null) : null,
      status: f.status as AdminFeedback["status"], reply: f.reply as string | null, repliedAt: f.replied_at as string | null, createdAt: f.created_at as string,
    }))),
    errors: ((errors.data ?? []) as Record<string, unknown>[]).map((e) => ({
      id: e.id as number, fingerprint: e.fingerprint as string, userId: e.user_id as string | null,
      name: e.user_id ? nameOf.get(e.user_id as string) ?? "Someone" : null,
      kind: e.kind as string, message: e.message as string, detail: e.detail as string | null, page: e.page as string | null, app: e.app as string | null,
      count: e.count as number, firstSeen: e.first_seen as string, lastSeen: e.last_seen as string, resolvedAt: e.resolved_at as string | null,
    })),
    totals: {
      photos: photos.count ?? 0, invitesOpen: invites.count ?? 0,
      aiSpent: budget?.total ?? 0,
      aiLeft: budget ? (budget.wallet ? budget.wallet.balance : Math.max(0, MONTHLY_LIMIT - budget.total)) : null,
      aiMode: budget?.mode ?? "monthly",
    },
    limits: plan.limits, limitProblems: plan.problems, checks, uptime, speed, lastDbBackup: backups === null ? undefined : (backups[0]?.day ?? null),
    at: new Date().toISOString(),
  };
  return json(out);
}

export async function POST(req: Request) {
  const no = await guard(req);
  if (no) return no;
  const db = admin();
  const b = await req.json().catch(() => ({})) as { action?: string; id?: number; status?: string; reply?: string; fingerprint?: string; open?: boolean };

  if (b.action === "feedback" && Number.isInteger(b.id)) {
    const patch: Record<string, unknown> = {};
    if (b.status === "new" || b.status === "seen" || b.status === "done") patch.status = b.status;
    const reply = typeof b.reply === "string" ? b.reply.trim().slice(0, 2000) : undefined;
    if (reply) { patch.reply = reply; patch.replied_at = new Date().toISOString(); patch.status = patch.status ?? "done"; }
    if (!Object.keys(patch).length) return json({ error: "Nothing to change." }, 400);
    const { data: row, error } = await db.from("feedback").update(patch).eq("id", b.id).select("user_id").single();
    if (error || !row) return json({ error: `Couldn't save it: ${error?.message ?? "not found"}` }, 500);
    let notified = 0;
    if (reply) {
      notified = await notify([row.user_id as string], { title: "HangTag replied to your feedback", body: reply.slice(0, 140), url: "/feedback" }, `feedback-reply:${b.id}:${Date.now()}`).catch(() => 0);
    }
    return json({ ok: true, notified });
  }

  if (b.action === "delete-feedback" && Number.isInteger(b.id)) {
    const { data: row } = await db.from("feedback").select("screenshot").eq("id", b.id).maybeSingle();
    const { error } = await db.from("feedback").delete().eq("id", b.id);
    if (error) return json({ error: `Couldn't delete it: ${error.message}` }, 500);
    if (row?.screenshot) await deleteScreenshot(row.screenshot as string).catch(() => undefined);
    return json({ ok: true });
  }

  if (b.action === "resolve" && typeof b.fingerprint === "string") {
    const { error } = await db.from("error_reports").update({ resolved_at: b.open ? null : new Date().toISOString() }).eq("fingerprint", b.fingerprint);
    if (error) return json({ error: `Couldn't save it: ${error.message}` }, 500);
    return json({ ok: true });
  }

  if (b.action === "delete-error" && typeof b.fingerprint === "string") {
    const { error } = await db.from("error_reports").delete().eq("fingerprint", b.fingerprint);
    if (error) return json({ error: `Couldn't delete it: ${error.message}` }, 500);
    return json({ ok: true });
  }

  return json({ error: "Unknown action." }, 400);
}
