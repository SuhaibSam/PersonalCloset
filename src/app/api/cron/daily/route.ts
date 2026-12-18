import { admin, budgetState, json, MONTHLY_LIMIT } from "@/lib/server/ai";
import { runChecks } from "@/lib/server/health";
import { notify, pushConfigured } from "@/lib/server/push";
import { r2Configured } from "@/lib/server/r2";
import { driveConfigured, runBackup, WEEK } from "@/lib/server/drive";
import { logServerError } from "@/lib/server/reports";
import { emptyOldBins } from "@/lib/server/bin";
import { planLimits, size, WARN_AT } from "@/lib/server/limits";
import { latestChecks } from "@/lib/server/checks";
import { backupDatabase } from "@/lib/server/dbBackup";
import { prepFor, prepLine } from "@/lib/prep";
import type { Item, Outfit } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Runs every hour (Supabase → hourly_job.sql; vercel.json also runs it once a day as a fallback),
// with CRON_SECRET. Everything happens at 8 pm in each person's own time zone (saved by the app):
//   1. "Did you wear it today?" for outfits planned for their today and not ticked off yet
//   2. a notification to the site owner when something needs a look (setup, AI credit, photos)
//   3. the weekly Google Drive backups of the people who turned them on (any hour)
//   4. the nightly database backup to Cloudflare (22:00 UTC), and the daily tidy-up (16:00 UTC)
// Each notification is sent once, so running more often never repeats one.

const ZONE = process.env.APP_TIMEZONE?.trim() || "Asia/Dubai";
const AED = 3.6725;
/** The evening window: 8 pm, or up to 11 pm if an hourly run was missed. */
const EVENING = (h: number) => h >= 20 && h < 23;

const validZone = (tz: string | null | undefined) => {
  if (!tz) return ZONE;
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz; } catch { return ZONE; }
};
/** Today's date and the hour, in a time zone. */
function localNow(tz: string, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24 };
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "Not allowed" }, 401);
  const started = Date.now();
  const deadline = started + 52_000;
  const report: Record<string, unknown> = { at: new Date().toISOString() };
  const db = admin();

  // ── the nightly database backup (the 22:00 UTC run, 2am in Dubai), first while there's time
  if (new Date().getUTCHours() === 22 || new URL(req.url).searchParams.get("backup") === "1") {
    try {
      const b = await backupDatabase();
      report.dbBackup = { rows: b.rows, size: size(b.bytes), problems: b.problems };
    } catch (e) {
      report.dbBackupError = (e as Error).message;
      await logServerError("Nightly database backup", e);
      const { data: owners } = await db.from("profiles").select("id").eq("can_invite", true);
      await notify((owners ?? []).map((o) => o.id as string), {
        title: "Last night's database backup didn't work",
        body: (e as Error).message.slice(0, 140),
        url: "/admin",
      }, `db-backup-failed:${new Date().toISOString().slice(0, 10)}`).catch(() => 0);
    }
  }
  const zones = new Map<string, string>();
  const { data: prefs } = await db.from("user_prefs").select("user_id, tz");
  (prefs ?? []).forEach((p) => zones.set(p.user_id as string, validZone(p.tz as string | null)));
  const here = (userId: string) => localNow(zones.get(userId) ?? ZONE);
  const utc = new Date();
  const around = [-1, 0, 1].map((d) => new Date(utc.getTime() + d * 86_400_000).toISOString().slice(0, 10));

  // 1. did you wear it?
  try {
    let reminded = 0;
    if (pushConfigured()) {
      // outfits planned for someone's today, where it's evening for them now
      const { data: planned } = await db.from("outfits").select("id, owner_id, title, layout, planned_for")
        .in("planned_for", around).in("status", ["saved", "accepted"]).is("deleted_at", null);
      const list = ((planned ?? []) as Pick<Outfit, "id" | "owner_id" | "title" | "layout" | "planned_for">[])
        .filter((o) => { const t = here(o.owner_id); return o.planned_for === t.day && EVENING(t.hour); });
      if (list.length) {
        const [{ data: wears }, { data: items }] = await Promise.all([
          db.from("outfit_wears").select("outfit_id, day").in("outfit_id", list.map((o) => o.id)).in("day", around),
          db.from("items").select("id, owner_id, last_worn").in("id", [...new Set(list.flatMap((o) => o.layout.map((l) => l.item_id)))]),
        ]);
        const ticked = new Set((wears ?? []).map((w) => `${w.outfit_id}|${w.day}`));
        const byId = new Map(((items ?? []) as Pick<Item, "id" | "owner_id" | "last_worn">[]).map((i) => [i.id, i]));
        for (const o of list) {
          const mine = o.layout.map((l) => byId.get(l.item_id)).filter((i) => i && i.owner_id === o.owner_id);
          const day = o.planned_for!;
          if (ticked.has(`${o.id}|${day}`) || !mine.length || mine.every((i) => i!.last_worn === day)) continue;
          reminded += await notify([o.owner_id], {
            title: "Did you wear it today?",
            body: `You planned “${o.title}” for today. Tap to tick it off.`,
            url: `/outfits?wore=${o.id}&day=${day}`,
          }, `wear-check:${o.id}:${day}`);
        }
      }
    }
    report.reminded = reminded;
  } catch (e) { report.remindError = (e as Error).message; await logServerError("Evening reminders", e); }

  // 1a. tonight's prep: in the evening, for an outfit planned for tomorrow, what to iron, wash, collect…
  try {
    let preps = 0;
    if (pushConfigured()) {
      const next = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      const ahead = [...around, new Date(utc.getTime() + 2 * 86_400_000).toISOString().slice(0, 10)];
      const { data: planned } = await db.from("outfits").select("id, owner_id, title, layout, planned_for")
        .in("planned_for", ahead).in("status", ["saved", "accepted"]).is("deleted_at", null);
      const list = ((planned ?? []) as Pick<Outfit, "id" | "owner_id" | "title" | "layout" | "planned_for">[])
        .filter((o) => { const t = here(o.owner_id); return o.planned_for === next(t.day) && EVENING(t.hour); });
      if (list.length) {
        const { data: its } = await db.from("items").select("*").in("id", [...new Set(list.flatMap((o) => o.layout.map((l) => l.item_id)))]).is("deleted_at", null);
        const byId = new Map(((its ?? []) as Item[]).map((i) => [i.id, i]));
        for (const o of list) {
          const pieces = o.layout.map((l) => byId.get(l.item_id)).filter((i): i is Item => Boolean(i) && i!.owner_id === o.owner_id);
          const tasks = prepFor(pieces);
          if (!tasks.length) continue; // nothing to do: no need to say so
          preps += await notify([o.owner_id], {
            title: "Tonight's prep",
            body: `For “${o.title || "tomorrow's outfit"}”: ${prepLine(tasks)}`.slice(0, 180),
            url: "/today",
          }, `prep:${o.id}:${o.planned_for}`);
        }
      }
    }
    report.preps = preps;
  } catch (e) { report.prepError = (e as Error).message; await logServerError("Tonight's prep", e); }

  // 1b. tailor pick-ups: the evening before the pick-up day, and once the evening after if it's still there
  try {
    let pickups = 0;
    if (pushConfigured()) {
      const days = [...around, new Date(utc.getTime() + 2 * 86_400_000).toISOString().slice(0, 10), new Date(utc.getTime() - 2 * 86_400_000).toISOString().slice(0, 10)];
      const { data: due } = await db.from("item_repairs").select("item_id, owner_id, shop, due").eq("at_shop", true).in("due", days);
      if (due?.length) {
        const { data: its } = await db.from("items").select("id, name, repair_since").in("id", due.map((r) => r.item_id)).is("deleted_at", null);
        const byId = new Map((its ?? []).map((i) => [i.id as string, i]));
        const shift = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
        for (const r of due) {
          const it = byId.get(r.item_id as string), t = here(r.owner_id as string);
          if (!it?.repair_since || !EVENING(t.hour)) continue;
          const where = (r.shop as string) || "the tailor";
          if (r.due === shift(t.day, 1)) {
            pickups += await notify([r.owner_id as string], { title: "Pick-up tomorrow", body: `${it.name} is ready to collect from ${where} tomorrow.`, url: "/repairs" }, `repair-due:${r.item_id}:${r.due}`);
          } else if (r.due === shift(t.day, -1)) {
            pickups += await notify([r.owner_id as string], { title: "Still at the tailor?", body: `${it.name} was due back from ${where} yesterday. Tap “It's fixed” once you have it.`, url: "/repairs" }, `repair-late:${r.item_id}:${r.due}`);
          }
        }
      }
    }
    report.pickups = pickups;
  } catch (e) { report.pickupError = (e as Error).message; await logServerError("Tailor reminders", e); }

  // 2. anything wrong? (one notification to the site owner a day at most, in their evening)
  try {
    const { data: ownerRows } = await db.from("profiles").select("id").eq("can_invite", true);
    const owners = (ownerRows ?? []).map((o) => o.id as string).filter((id) => EVENING(here(id).hour));
    const issues: string[] = [];
    if (owners.length) {
      for (const c of await runChecks()) {
        const broken = !c.ok && (!c.optional || (c.name.startsWith("Photo storage") && r2Configured()));
        if (broken) issues.push(`${c.name}: ${c.detail}`);
    }
    const b = await budgetState().catch(() => null);
    if (b?.mode === "wallet" && b.wallet && b.wallet.balance < 2) issues.push(`AI credit is low: ${(b.wallet.balance * AED).toFixed(1)} AED left. Top up in Google AI Studio, then add it in Me → Admin dashboard → People → AI budget.`);
    if (b?.mode === "monthly" && b.total >= MONTHLY_LIMIT * 0.9) issues.push(`This month's AI budget is ${Math.round((b.total / MONTHLY_LIMIT) * 100)}% used.`);
    // feedback nobody has read, and problems on people's phones in the last day
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [{ count: unread }, { data: fresh }] = await Promise.all([
      db.from("feedback").select("id", { count: "exact", head: true }).eq("status", "new"),
      db.from("error_reports").select("fingerprint").is("resolved_at", null).gte("last_seen", since),
    ]);
    if (unread) issues.push(`${unread} feedback message${unread === 1 ? "" : "s"} waiting. Open Me → Admin dashboard.`);
    const kinds = new Set((fresh ?? []).map((e) => e.fingerprint as string)).size;
    // the last upload didn't pass the automatic checks (so it wasn't published)
    const checks = await latestChecks().catch(() => null);
    if (checks?.ok === false) issues.push(`Automatic checks failed on your last upload (“${checks.title}”), so it wasn't published. Open Me → Admin dashboard to see why.`);
    // free plans filling up
    const plan = await planLimits().catch(() => null);
    for (const l of plan?.limits ?? []) {
      if (l.used >= l.limit * WARN_AT) issues.push(`${l.name} is ${Math.round((l.used / l.limit) * 100)}% full (${size(l.used)} of ${size(l.limit)}). Open Me → Admin dashboard to see what to do.`);
    }
    if (kinds) issues.push(`${kinds} problem${kinds === 1 ? "" : "s"} in the app in the last day. Open Me → Admin dashboard → Problems.`);
    if (r2Configured()) {
      const stuck = await photosNotInCloudflare().catch(() => 0);
      if (stuck) issues.push(`${stuck} photo${stuck === 1 ? " is" : "s are"} still in Supabase. Open Me → Admin dashboard → Photo storage to move ${stuck === 1 ? "it" : "them"}.`);
    }
    }
    report.issues = owners.length ? issues : "not evening for the owner";
    if (issues.length && pushConfigured()) {
      for (const id of owners) {
        await notify([id], {
          title: "HangTag needs a look",
          body: issues.length === 1 ? issues[0] : `${issues[0]} (and ${issues.length - 1} more)`,
          url: "/admin",
        }, `owner-alert:${id}:${here(id).day}`);
      }
    }
  } catch (e) { report.alertError = (e as Error).message; await logServerError("Owner alerts", e); }

  // 3. weekly backups to Google Drive
  try {
    const backups: Record<string, string> = {};
    if (driveConfigured()) {
      const { data: rows } = await db.from("drive_backups").select("user_id, last_done_at, state").eq("enabled", true);
      const due = (rows ?? []).filter((r) => !r.last_done_at || Date.now() - new Date(r.last_done_at as string).getTime() > WEEK - 3_600_000
        || Object.keys((r.state as { files?: object })?.files ?? {}).length === 0);
      for (const r of due) {
        if (Date.now() > deadline - 15_000) { backups[r.user_id as string] = "next time"; continue; }
        try {
          const p = await runBackup(r.user_id as string, deadline);
          backups[r.user_id as string] = p.done ? "done" : `${p.left} left`;
        } catch (e) {
          backups[r.user_id as string] = (e as Error).message;
          await logServerError("Drive backup", e);
          await notify([r.user_id as string], {
            title: "Your Google Drive backup stopped",
            body: (e as Error).message.slice(0, 150),
            url: "/settings?drive=1#backup",
          }, `drive-error:${r.user_id}:${here(r.user_id as string).day}`).catch(() => 0);
        }
      }
    }
    report.backups = backups;
  } catch (e) { report.backupError = (e as Error).message; await logServerError("Drive backups", e); }

  // ── tidying, once a day (the 16:00 UTC run): the bin after 30 days, old speed measurements
  if (new Date().getUTCHours() === 16 || new URL(req.url).searchParams.get("tidy") === "1") {
    try {
      report.bin = await emptyOldBins();
      await db.from("web_vitals").delete().lt("at", new Date(Date.now() - 30 * 86_400_000).toISOString());
    } catch (e) { report.tidyError = (e as Error).message; await logServerError("Daily tidy-up", e); }
  }

  return json(report);
}

/** Photos of pieces and designs that aren't in Cloudflare yet. */
async function photosNotInCloudflare() {
  const db = admin();
  const paths = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from("items").select("image_path, studio_path, back_path, original_path, back_original_path").range(from, from + 999);
    (data ?? []).forEach((r) => Object.values(r).forEach((p) => p && paths.add(p as string)));
    if (!data || data.length < 1000) break;
  }
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from("designs").select("image_path, fabric_path, detail_path").range(from, from + 999);
    (data ?? []).forEach((r) => Object.values(r).forEach((p) => p && paths.add(p as string)));
    if (!data || data.length < 1000) break;
  }
  const there = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from("photos_r2").select("path").range(from, from + 999);
    (data ?? []).forEach((r) => there.add(r.path as string));
    if (!data || data.length < 1000) break;
  }
  return [...paths].filter((p) => !there.has(p)).length;
}
