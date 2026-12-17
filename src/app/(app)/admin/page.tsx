"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { AiBudget } from "@/components/AiBudget";
import { HealthCheck } from "@/components/HealthCheck";
import { InviteFriends } from "@/components/InviteFriends";
import { PhotoStorage } from "@/components/PhotoStorage";
import { SpeedReport } from "@/components/SpeedReport";
import { DbBackups } from "@/components/DbBackups";
import { Avatar, ErrorNote, PageTitle, Panel, Spinner } from "@/components/ui";
import type { AdminData, AdminError, AdminFeedback, AdminPerson } from "@/app/api/admin/route";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

// The site owner's dashboard: everyone at a glance, what people have sent, and problems
// on people's phones and in the server's jobs.

const AED = 3.6725;
const ADVICE: Record<string, string> = {
  db: "Delete old error reports and fixed problems, or upgrade Supabase.",
  storage: "Move photos to Cloudflare (Photo storage, below).",
  r2: "Clear out pieces nobody wears, or upgrade Cloudflare's plan.",
};
const MB = 1024 * 1024, GB = 1024 * MB;
const size = (b: number) => (b >= GB ? `${(b / GB).toFixed(b >= 10 * GB ? 0 : 1)} GB` : b >= MB ? `${Math.round(b / MB)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const aed = (usd: number) => `${(usd * AED).toFixed(usd * AED < 10 ? 1 : 0)} AED`;
const TABS = [
  { id: "overview", label: "Overview" },
  { id: "people", label: "People" },
  { id: "feedback", label: "Feedback" },
  { id: "problems", label: "Problems" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function ago(iso: string | null) {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 31) return `${d} day${d === 1 ? "" : "s"} ago`;
  const mo = Math.round(d / 30);
  return mo < 12 ? `${mo} month${mo === 1 ? "" : "s"} ago` : `${Math.round(mo / 12)} year${mo < 18 ? "" : "s"} ago`;
}

async function call(method: "GET" | "POST", body?: unknown) {
  const { data } = await supabase().auth.getSession();
  const r = await fetch("/api/admin", {
    method, cache: "no-store",
    headers: { authorization: `Bearer ${data.session?.access_token ?? ""}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `That didn't work (${r.status}).`);
  return j;
}

export default function AdminPage() {
  return <Suspense fallback={<Spinner />}><Dashboard /></Suspense>;
}

function Dashboard() {
  const { profile } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "overview") as Tab;
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    call("GET").then((d) => { setData(d as AdminData); setError(null); }).catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => { if (profile?.can_invite) load(); }, [profile?.can_invite, load]);
  const go = (t: Tab) => router.replace(t === "overview" ? "/admin" : `/admin?tab=${t}`, { scroll: false });

  if (profile && !profile.can_invite) return <p className="text-mute">Only the site owner can see this page.</p>;

  const newFeedback = data?.feedback.filter((f) => f.status === "new").length ?? 0;
  const groups = data ? groupErrors(data.errors) : [];
  const open = groups.filter((g) => !g.resolved).length;

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle action={<button className="btn btn-ghost btn-sm" onClick={load}>Refresh</button>}>Admin</PageTitle>
      <div className="-mt-2 grid grid-cols-4 gap-1 rounded-full bg-paper p-1" role="tablist" aria-label="Dashboard sections">
        {TABS.map((t) => {
          const n = t.id === "feedback" ? newFeedback : t.id === "problems" ? open : 0;
          return (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => go(t.id)}
              className={`relative whitespace-nowrap rounded-full px-0.5 py-2 text-[12px] font-semibold transition-colors min-[380px]:text-[13px] sm:text-sm ${tab === t.id ? "bg-ink text-on-ink" : "text-mute hover:text-ink"}`}>
              {t.label}
              {n > 0 && <span className="absolute -top-1 right-0 grid min-w-[1.15rem] place-items-center rounded-full bg-rose px-1 text-[10px] font-bold leading-[1.15rem] text-on-ink" aria-label={`${n} to look at`}>{n}</span>}
            </button>
          );
        })}
      </div>

      <ErrorNote>{error}</ErrorNote>
      {!data && !error && <div className="mt-10"><Spinner label="Loading the dashboard" /></div>}
      {data && (
        <div className="mt-5">
          {tab === "overview" && <Overview d={data} groups={groups} newFeedback={newFeedback} go={go} openHealth={params.get("health") === "1"} />}
          {tab === "people" && <People people={data.people} />}
          {tab === "feedback" && <FeedbackList items={data.feedback} reload={load} />}
          {tab === "problems" && <Problems groups={groups} reload={load} />}
          <p className="mt-6 text-center text-xs text-mute">Updated {ago(data.at)}</p>
        </div>
      )}
    </div>
  );
}

// ── Overview ──────────────────────────────────────────────────────────────────────────────

function Stat({ value, label, sub }: { value: string; label: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-paper p-4">
      <p className="font-display text-2xl font-extrabold tabular-nums">{value}</p>
      <p className="mt-0.5 text-sm font-semibold">{label}</p>
      {sub && <p className="mt-0.5 text-xs text-mute">{sub}</p>}
    </div>
  );
}

function Overview({ d, groups, newFeedback, go, openHealth }: { d: AdminData; groups: ErrorGroup[]; newFeedback: number; go: (t: Tab) => void; openHealth: boolean }) {
  const week = Date.now() - 7 * 86_400_000;
  const active = d.people.filter((p) => p.lastSeen && new Date(p.lastSeen).getTime() > week).length;
  const clothes = d.people.reduce((s, p) => s + p.items, 0);
  const outfits = d.people.reduce((s, p) => s + p.outfits, 0);
  const openGroups = groups.filter((g) => !g.resolved);
  const recent = openGroups.filter((g) => new Date(g.lastSeen).getTime() > Date.now() - 86_400_000).length;
  const backupTrouble = d.people.filter((p) => p.drive?.on && p.drive.error);
  const quiet = d.people.filter((p) => !p.owner && (!p.lastSeen || new Date(p.lastSeen).getTime() < Date.now() - 30 * 86_400_000));

  const todo: { text: string; action?: { label: string; tab: Tab }; link?: string }[] = [];
  if (d.checks?.ok === false) todo.push({ text: `Automatic checks failed on your last upload (“${d.checks.title}”). It wasn't published: the site still runs the version before it.`, link: d.checks.url });
  if (d.uptime?.lastDown && !d.uptime.lastDown.to) todo.push({ text: `HangTag stopped answering ${ago(d.uptime.lastDown.from)}. Check Supabase (a paused project) and Vercel.`, link: d.uptime.url });
  if (d.lastDbBackup !== undefined && (!d.lastDbBackup || Date.now() - Date.parse(`${d.lastDbBackup}T23:59:59Z`) > 2 * 86_400_000))
    todo.push({ text: d.lastDbBackup ? `The nightly database backup hasn't run since ${d.lastDbBackup}. Open Database backups below and tap Back up now.` : "There's no database backup yet. Open Database backups below and tap Back up now." });
  if (newFeedback) todo.push({ text: `${newFeedback} new feedback message${newFeedback === 1 ? "" : "s"}`, action: { label: "Read", tab: "feedback" } });
  if (openGroups.length) todo.push({ text: `${openGroups.length} open problem${openGroups.length === 1 ? "" : "s"}${recent ? `, ${recent} in the last day` : ""}`, action: { label: "Look", tab: "problems" } });
  for (const p of backupTrouble) todo.push({ text: `${p.name}'s Google Drive backup stopped: ${p.drive!.error}`, action: { label: "See", tab: "people" } });
  for (const l of d.limits ?? []) {
    if (l.used >= l.limit * 0.8) todo.push({ text: `${l.name} is ${Math.round((l.used / l.limit) * 100)}% full. ${ADVICE[l.id] ?? ""}` });
  }
  if (quiet.length) todo.push({ text: `${quiet.map((p) => p.name).join(", ")} ${quiet.length === 1 ? "hasn't" : "haven't"} opened HangTag in a month`, action: { label: "See", tab: "people" } });

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat value={String(d.people.length)} label="People" sub={`${active} here this week`} />
        <Stat value={String(clothes)} label="Clothes" sub={`${outfits} outfits`} />
        <Stat value={aed(d.totals.aiSpent)} label="AI this month" sub={d.totals.aiLeft === null ? undefined : `${aed(d.totals.aiLeft)} left`} />
        <Stat value={String(d.totals.photos)} label="Photos in Cloudflare" sub={`${d.totals.invitesOpen} open invite${d.totals.invitesOpen === 1 ? "" : "s"}`} />
      </div>

      {d.checks && (
        <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-paper px-4 py-3 text-sm">
          <span className={`inline-block h-2.5 w-2.5 rounded-full ${d.checks.running ? "bg-manila-dark" : d.checks.ok ? "bg-ok" : "bg-err"}`} aria-hidden="true" />
          <span className="font-semibold">Automatic checks</span>
          <span className="text-mute">{d.checks.running ? "running on your last upload" : d.checks.ok ? `passed on your last upload, ${ago(d.checks.at)}` : `failed on your last upload, ${ago(d.checks.at)}`}</span>
        </p>
      )}

      {d.uptime && d.uptime.checks > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-paper px-4 py-3 text-sm">
          <span className={`inline-block h-2.5 w-2.5 rounded-full ${d.uptime.lastDown && !d.uptime.lastDown.to ? "bg-err" : d.uptime.failed ? "bg-manila-dark" : "bg-ok"}`} aria-hidden="true" />
          <span className="font-semibold">Uptime</span>
          <span className="text-mute">
            {d.uptime.percent}% of the last {d.uptime.checks} checks
            {d.uptime.lastDown ? (d.uptime.lastDown.to ? `, last down ${ago(d.uptime.lastDown.from)}` : ", down now") : ", never down"}
          </span>
        </p>
      )}

      <section className="mt-5 rounded-2xl bg-paper p-4">
        <h2 className="font-bold">Needs a look</h2>
        {todo.length === 0 ? <p className="mt-1 text-sm text-mute">Nothing right now. Everyone&apos;s fine.</p> : (
          <ul className="mt-2 divide-y divide-line/70">
            {todo.map((t) => (
              <li key={t.text} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0 text-sm">{t.text}</span>
                {t.action && <button className="btn btn-ghost btn-sm shrink-0" onClick={() => go(t.action!.tab)}>{t.action.label}</button>}
                {t.link && <button className="btn btn-ghost btn-sm shrink-0" onClick={() => window.open(t.link, "_blank", "noopener")}>See why</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-4 rounded-2xl bg-paper p-4">
        <h2 className="font-bold">Free plans</h2>
        <p className="mt-0.5 text-sm text-mute">How full Supabase and Cloudflare are. You&apos;ll get an alert at 80%.</p>
        {(d.limits ?? []).length === 0 && !(d.limitProblems ?? []).length && <p className="mt-3 text-sm text-mute">Not measured yet.</p>}
        <ul className="mt-3 space-y-4">
          {(d.limits ?? []).map((l) => {
            const pct = Math.min(100, (l.used / l.limit) * 100);
            const tone = pct >= 95 ? "bg-err" : pct >= 80 ? "bg-manila-dark" : "bg-cobalt";
            return (
              <li key={l.id}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold">{l.name}</span>
                  <span className="shrink-0 tabular-nums text-mute">{size(l.used)} of {size(l.limit)}</span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-chalk" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={`${l.name}: ${Math.round(pct)}% used`}>
                  <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(pct, 1.5)}%` }} />
                </div>
                <p className="mt-1 text-xs text-mute">{Math.round(pct)}% used. {l.note}{pct >= 80 && ADVICE[l.id] ? ` ${ADVICE[l.id]}` : ""}</p>
              </li>
            );
          })}
        </ul>
        {(d.limitProblems ?? []).map((p) => <p key={p} className="mt-3 text-sm text-err">{p}</p>)}
        <p className="mt-4 text-xs text-mute">Data transfer and Vercel&apos;s usage can&apos;t be measured from here. They&apos;re on each service&apos;s own usage page.</p>
      </section>

      <section className="mt-4 rounded-2xl bg-paper p-4">
        <h2 className="font-bold">App speed</h2>
        <p className="mt-0.5 text-sm text-mute">How fast HangTag is on people&apos;s phones, last 7 days.</p>
        <SpeedReport speed={d.speed} />
      </section>

      <section className="mt-4 rounded-2xl bg-paper px-4">
        <Panel title="Health check" hint="Tests the setup: database, AI, photos, notifications." open={openHealth}>
          <HealthCheck />
        </Panel>
        <Panel title="Database backups" hint="Every night, the last 14 kept. Bring back what's missing.">
          <DbBackups />
        </Panel>
        <Panel title="Photo storage" hint="Where everyone's photos are kept.">
          <PhotoStorage />
        </Panel>
      </section>
    </>
  );
}

// ── People ────────────────────────────────────────────────────────────────────────────────

function People({ people }: { people: AdminPerson[] }) {
  const sorted = useMemo(() => [...people].sort((a, b) => (b.lastSeen ?? "").localeCompare(a.lastSeen ?? "")), [people]);
  return (
    <>
    <section className="mb-4 rounded-2xl bg-paper px-4">
      <Panel title="Invite a friend" hint="Only you can invite people.">
        <InviteFriends bare />
      </Panel>
      <Panel title="AI budget" hint="The monthly budget, and how much each person can use.">
        <AiBudget />
      </Panel>
    </section>
    <ul className="space-y-3">
      {sorted.map((p) => (
        <li key={p.id} className="rounded-2xl bg-paper p-4">
          <div className="flex items-center gap-3">
            <Avatar name={p.name} size={40} rose={p.owner} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{p.name} {p.owner && <span className="ml-1 rounded-full bg-manila px-2 py-0.5 align-middle text-[11px] font-semibold text-on-manila">Owner</span>}</p>
              <p className="truncate text-sm text-mute">@{p.username}{!p.approved && " · waiting for an invite"}</p>
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <Fact k="Last here" v={p.lastSeen ? `${ago(p.lastSeen)}${p.app ? `, ${p.app}` : ""}` : "Not since the dashboard was added"} wide />
            <Fact k="Closet" v={`${p.items} clothes, ${p.outfits} outfits`} />
            <Fact k="AI this month" v={`${aed(p.ai.spent)}${p.ai.allowance === null ? "" : ` of ${aed(p.ai.allowance)}`}`} />
            <Fact k="Notifications" v={p.notifications ? "On (Android app)" : "Off"} />
            <Fact k="Drive backup" v={!p.drive ? "Off" : !p.drive.on ? "Paused" : p.drive.error ? "Stopped" : p.drive.lastDone ? `Done ${ago(p.drive.lastDone)}` : "Starting"} bad={Boolean(p.drive?.on && p.drive.error)} />
            <Fact k="Joined" v={new Date(p.joined).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} />
            {p.tz && <Fact k="Time zone" v={p.tz.replace(/_/g, " ")} />}
          </dl>
          {p.drive?.on && p.drive.error && <p className="mt-2 rounded-xl bg-rose-soft px-3 py-2 text-sm text-ink">{p.drive.error}</p>}
        </li>
      ))}
    </ul>
    </>
  );
}

function Fact({ k, v, wide, bad }: { k: string; v: string; wide?: boolean; bad?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="text-xs text-mute">{k}</dt>
      <dd className={`break-words ${bad ? "font-semibold text-rose" : ""}`}>{v}</dd>
    </div>
  );
}

// ── Feedback ──────────────────────────────────────────────────────────────────────────────

const KIND_LABEL: Record<string, string> = { problem: "Problem", idea: "Idea", other: "Feedback" };

function FeedbackList({ items, reload }: { items: AdminFeedback[]; reload: () => void }) {
  const [show, setShow] = useState<"open" | "all">("open");
  const [big, setBig] = useState<string | null>(null);
  const list = show === "open" ? items.filter((f) => f.status !== "done") : items;
  return (
    <>
      <Filter value={show} onChange={setShow} options={[["open", `To do (${items.filter((f) => f.status !== "done").length})`], ["all", `All (${items.length})`]]} />
      {list.length === 0 ? <p className="mt-6 text-center text-mute">{show === "open" ? "All caught up." : "No feedback yet."}</p> : (
        <ul className="mt-4 space-y-3">{list.map((f) => <FeedbackCard key={f.id} f={f} reload={reload} onZoom={setBig} />)}</ul>
      )}
      {big && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Screenshot" onClick={() => setBig(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={big} alt="Screenshot" className="max-h-[85dvh] max-w-full rounded-xl object-contain" />
          <button className="btn btn-ghost absolute bottom-6 bg-paper" onClick={() => setBig(null)}>Close</button>
        </div>
      )}
    </>
  );
}

function FeedbackCard({ f, reload, onZoom }: { f: AdminFeedback; reload: () => void; onZoom: (url: string) => void }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const act = async (body: Record<string, unknown>, after?: () => void) => {
    setBusy(true); setError(null);
    try { await call("POST", { id: f.id, ...body }); after?.(); reload(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  // reading it counts as seen
  useEffect(() => { if (f.status === "new") call("POST", { action: "feedback", id: f.id, status: "seen" }).catch(() => undefined); }, [f.id, f.status]);

  return (
    <li className="rounded-2xl bg-paper p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="font-semibold">{f.name}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${f.kind === "problem" ? "bg-rose-soft text-ink" : f.kind === "idea" ? "bg-info-soft text-ink" : "bg-chalk text-mute"}`}>{KIND_LABEL[f.kind] ?? f.kind}</span>
        {f.status === "new" && <span className="rounded-full bg-rose px-2 py-0.5 text-xs font-semibold text-on-ink">New</span>}
        {f.status === "done" && <span className="rounded-full bg-ok-soft px-2 py-0.5 text-xs font-medium text-ink">Done</span>}
        <span className="ml-auto text-xs text-mute">{ago(f.createdAt)}</span>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words">{f.message}</p>
      {f.screenshot && (
        <button className="mt-3 block overflow-hidden rounded-xl border border-line" onClick={() => onZoom(f.screenshot!)} aria-label="Show the screenshot bigger">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={f.screenshot} alt="Screenshot they attached" className="h-40 w-auto max-w-full object-cover" />
        </button>
      )}
      {(f.page || f.app) && <p className="mt-2 text-xs text-mute">{[f.page && `On ${f.page}`, f.app].filter(Boolean).join(", ")}</p>}

      {f.reply && (
        <div className="mt-3 rounded-xl bg-chalk px-3 py-2.5">
          <p className="text-xs font-semibold text-mute">You replied {ago(f.repliedAt)}</p>
          <p className="mt-0.5 whitespace-pre-wrap break-words">{f.reply}</p>
        </div>
      )}
      <textarea className="field mt-3 min-h-[4.5rem] resize-y text-sm" value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)}
        placeholder={f.reply ? "Write another reply" : `Reply to ${f.name} (they'll get a notification)`} aria-label={`Reply to ${f.name}`} />
      <ErrorNote>{error}</ErrorNote>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-primary btn-sm" disabled={!reply.trim() || busy} onClick={() => act({ action: "feedback", reply }, () => setReply(""))}>Send reply</button>
        {f.status !== "done"
          ? <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ action: "feedback", status: "done" })}>Mark done</button>
          : <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ action: "feedback", status: "seen" })}>Move back to to do</button>}
        <button className={`btn btn-sm ${sure ? "btn-danger" : "btn-ghost"}`} disabled={busy}
          onClick={() => (sure ? act({ action: "delete-feedback" }) : setSure(true))} onBlur={() => setSure(false)}>
          {sure ? "Tap again to delete" : "Delete"}
        </button>
      </div>
    </li>
  );
}

// ── Problems ──────────────────────────────────────────────────────────────────────────────

type ErrorGroup = {
  fingerprint: string; kind: string; message: string; detail: string | null; count: number;
  people: string[]; pages: string[]; apps: string[]; firstSeen: string; lastSeen: string; resolved: boolean;
};

function groupErrors(rows: AdminError[]): ErrorGroup[] {
  const by = new Map<string, ErrorGroup>();
  for (const e of rows) {
    const g = by.get(e.fingerprint) ?? { fingerprint: e.fingerprint, kind: e.kind, message: e.message, detail: e.detail, count: 0, people: [], pages: [], apps: [], firstSeen: e.firstSeen, lastSeen: e.lastSeen, resolved: true };
    g.count += e.count;
    if (e.name && !g.people.includes(e.name)) g.people.push(e.name);
    if (e.page && !g.pages.includes(e.page)) g.pages.push(e.page);
    if (e.app && !g.apps.includes(e.app)) g.apps.push(e.app);
    if (e.firstSeen < g.firstSeen) g.firstSeen = e.firstSeen;
    if (e.lastSeen > g.lastSeen) { g.lastSeen = e.lastSeen; g.message = e.message; g.detail = e.detail ?? g.detail; }
    if (!e.resolvedAt) g.resolved = false;
    by.set(e.fingerprint, g);
  }
  return [...by.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
}

const KIND: Record<string, string> = { crash: "Page crashed", error: "Error", photo: "Photo didn't load", server: "Server job" };

function Problems({ groups, reload }: { groups: ErrorGroup[]; reload: () => void }) {
  const [show, setShow] = useState<"open" | "fixed">("open");
  const list = groups.filter((g) => (show === "open" ? !g.resolved : g.resolved));
  return (
    <>
      <Filter value={show} onChange={setShow} options={[["open", `Open (${groups.filter((g) => !g.resolved).length})`], ["fixed", `Fixed (${groups.filter((g) => g.resolved).length})`]]} />
      <p className="mt-3 text-sm text-mute">Problems on people&apos;s phones and in the server&apos;s jobs, sent automatically. The same problem is counted, not listed again. A fixed problem that happens again comes back here.</p>
      {list.length === 0 ? <p className="mt-6 text-center text-mute">{show === "open" ? "No problems. Everything's running smoothly." : "Nothing marked fixed yet."}</p> : (
        <ul className="mt-4 space-y-3">{list.map((g) => <ProblemCard key={g.fingerprint} g={g} reload={reload} />)}</ul>
      )}
    </>
  );
}

function ProblemCard({ g, reload }: { g: ErrorGroup; reload: () => void }) {
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (body: Record<string, unknown>) => {
    setBusy(true); setError(null);
    try { await call("POST", { fingerprint: g.fingerprint, ...body }); reload(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return (
    <li className="rounded-2xl bg-paper p-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${g.kind === "crash" || g.kind === "server" ? "bg-rose-soft text-ink" : "bg-warn-soft text-ink"}`}>{KIND[g.kind] ?? g.kind}</span>
        <span className="font-semibold tabular-nums">{g.count}×</span>
        <span className="ml-auto text-xs text-mute">last {ago(g.lastSeen)}</span>
      </div>
      <p className="mt-2 break-words font-medium">{g.message}</p>
      <p className="mt-1 text-sm text-mute">
        {g.people.length ? `${g.people.join(", ")}` : "The server"}{g.pages.length ? `, on ${g.pages.slice(0, 3).join(", ")}` : ""}. First {ago(g.firstSeen)}.
      </p>
      {more && (
        <div className="mt-3 space-y-2 text-xs">
          {g.apps.length > 0 && <p className="text-mute">{g.apps.join("; ")}</p>}
          {g.detail && <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-chalk p-3 font-mono text-[11px] leading-relaxed">{g.detail}</pre>}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="mt-3 flex flex-wrap gap-2">
        {(g.detail || g.apps.length > 0) && <button className="btn btn-ghost btn-sm" onClick={() => setMore(!more)}>{more ? "Hide details" : "Details"}</button>}
        {g.resolved
          ? <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ action: "resolve", open: true })}>Reopen</button>
          : <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act({ action: "resolve" })}>Mark fixed</button>}
        {g.resolved && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ action: "delete-error" })}>Delete</button>}
      </div>
    </li>
  );
}

function Filter<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors ${value === v ? "border-ink bg-ink text-on-ink" : "border-line bg-paper text-mute hover:text-ink"}`}>{label}</button>
      ))}
    </div>
  );
}
