import { admin, budgetState, json, MONTHLY_LIMIT } from "@/lib/server/ai";
import { runChecks } from "@/lib/server/health";
import { notify, pushConfigured } from "@/lib/server/push";
import { r2Configured } from "@/lib/server/r2";
import { driveConfigured, runBackup, WEEK } from "@/lib/server/drive";
import type { Item, Outfit } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every evening (vercel.json: 16:00 UTC, 8 pm in Dubai), run by Vercel with CRON_SECRET:
//   1. "Did you wear it today?" for outfits planned for today and not ticked off yet
//   2. a notification to the site owner when something needs a look (setup, AI credit, photos)
//   3. the weekly Google Drive backups of the people who turned them on

const ZONE = process.env.APP_TIMEZONE?.trim() || "Asia/Dubai";
const todayThere = () => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const AED = 3.6725;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "Not allowed" }, 401);
  const started = Date.now();
  const deadline = started + 52_000;
  const day = todayThere();
  const report: Record<string, unknown> = { day };
  const db = admin();

  // 1. did you wear it?
  try {
    let reminded = 0;
    if (pushConfigured()) {
      const { data: planned } = await db.from("outfits").select("id, owner_id, title, layout")
        .eq("planned_for", day).in("status", ["saved", "accepted"]);
      const list = (planned ?? []) as Pick<Outfit, "id" | "owner_id" | "title" | "layout">[];
      if (list.length) {
        const [{ data: wears }, { data: items }] = await Promise.all([
          db.from("outfit_wears").select("outfit_id").eq("day", day).in("outfit_id", list.map((o) => o.id)),
          db.from("items").select("id, owner_id, last_worn").in("id", [...new Set(list.flatMap((o) => o.layout.map((l) => l.item_id)))]),
        ]);
        const ticked = new Set((wears ?? []).map((w) => w.outfit_id));
        const byId = new Map(((items ?? []) as Pick<Item, "id" | "owner_id" | "last_worn">[]).map((i) => [i.id, i]));
        for (const o of list) {
          const mine = o.layout.map((l) => byId.get(l.item_id)).filter((i) => i && i.owner_id === o.owner_id);
          if (ticked.has(o.id) || !mine.length || mine.every((i) => i!.last_worn === day)) continue;
          reminded += await notify([o.owner_id], {
            title: "Did you wear it today?",
            body: `You planned “${o.title}” for today. Tap to tick it off.`,
            url: `/outfits?wore=${o.id}&day=${day}`,
          }, `wear-check:${o.id}:${day}`);
        }
      }
    }
    report.reminded = reminded;
  } catch (e) { report.remindError = (e as Error).message; }

  // 2. anything wrong? (one notification to the site owner a day at most)
  try {
    const issues: string[] = [];
    for (const c of await runChecks()) {
      const broken = !c.ok && (!c.optional || (c.name.startsWith("Photo storage") && r2Configured()));
      if (broken) issues.push(`${c.name}: ${c.detail}`);
    }
    const b = await budgetState().catch(() => null);
    if (b?.mode === "wallet" && b.wallet && b.wallet.balance < 2) issues.push(`AI credit is low: ${(b.wallet.balance * AED).toFixed(1)} AED left. Top up in Google AI Studio, then add it in Me → AI budget.`);
    if (b?.mode === "monthly" && b.total >= MONTHLY_LIMIT * 0.9) issues.push(`This month's AI budget is ${Math.round((b.total / MONTHLY_LIMIT) * 100)}% used.`);
    if (r2Configured()) {
      const stuck = await photosNotInCloudflare().catch(() => 0);
      if (stuck) issues.push(`${stuck} photo${stuck === 1 ? " is" : "s are"} still in Supabase. Open Me → Photo storage to move ${stuck === 1 ? "it" : "them"}.`);
    }
    report.issues = issues;
    if (issues.length && pushConfigured()) {
      const { data: owners } = await db.from("profiles").select("id").eq("can_invite", true);
      await notify((owners ?? []).map((o) => o.id as string), {
        title: "HangTag needs a look",
        body: issues.length === 1 ? issues[0] : `${issues[0]} (and ${issues.length - 1} more)`,
        url: "/settings?health=1",
      }, `owner-alert:${day}`);
    }
  } catch (e) { report.alertError = (e as Error).message; }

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
          await notify([r.user_id as string], {
            title: "Your Google Drive backup stopped",
            body: (e as Error).message.slice(0, 150),
            url: "/settings?drive=1#backup",
          }, `drive-error:${r.user_id}:${day}`).catch(() => 0);
        }
      }
    }
    report.backups = backups;
  } catch (e) { report.backupError = (e as Error).message; }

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
