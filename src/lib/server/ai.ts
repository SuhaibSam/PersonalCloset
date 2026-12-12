import "server-only";
import { GoogleGenAI, ThinkingLevel, type GenerateContentParameters } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";

export const VISION_MODEL = process.env.GEMINI_VISION_MODEL || "gemini-3.8-flash";
export const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-2.1";
/** Monthly spending limit in US dollars (100 AED ≈ $27.20). */
export const MONTHLY_LIMIT = Number(process.env.AI_MONTHLY_LIMIT_USD || 27.2);
/** Worst-case cost we reserve before a redraw (a 1K Nano Banana 2.1 image is ~$0.034–0.045). */
export const REDRAW_RESERVE = 0.06;

// (quotes or spaces pasted around it are ignored)
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").replace(/^[\s"']+|[\s"']+$/g, "");
const GEMINI_KEY = (process.env.GEMINI_API_KEY ?? "").trim();

export const aiConfigured = () => Boolean(GEMINI_KEY && SERVICE_KEY && SUPABASE_URL);

export const gemini = () => new GoogleGenAI({ apiKey: GEMINI_KEY });

/**
 * Call Gemini with a low thinking level (much faster, cheaper). If a model doesn't
 * accept that setting, retry once with the model's default.
 */
/** Gemini is busy (several people at once, or a short-term rate limit): worth another go. */
const busy = (err: unknown) => /429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|overloaded|500|INTERNAL/i.test(String((err as any)?.message ?? err));

export async function generate(params: GenerateContentParameters, level: "MINIMAL" | "LOW") {
  // up to 2 retries, a few seconds apart, when Google says it's busy
  for (let attempt = 0; ; attempt++) {
    try {
      return await generateOnce(params, level);
    } catch (err) {
      if (attempt >= 2 || !busy(err)) throw err;
      console.warn(`Gemini busy, retrying (${attempt + 1})`, err);
      await new Promise((res) => setTimeout(res, 3000 * (attempt + 1) + Math.random() * 1500));
    }
  }
}

async function generateOnce(params: GenerateContentParameters, level: "MINIMAL" | "LOW") {
  const client = gemini();
  try {
    return await client.models.generateContent({
      ...params,
      config: { ...params.config, thinkingConfig: { thinkingLevel: ThinkingLevel[level] } },
    });
  } catch (err) {
    if (!/thinking|INVALID_ARGUMENT|400/i.test(String((err as any)?.message ?? err))) throw err;
    console.warn("Thinking level not accepted, retrying with default", err);
    return client.models.generateContent(params);
  }
}

export const admin = () => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

/**
 * Is SUPABASE_SERVICE_ROLE_KEY really the server's secret key? With the public (anon /
 * publishable) key by mistake, AI still answers but usage isn't recorded, budgets read as 0
 * and the server can't open private photos. Returns what's wrong, or null.
 */
export function serviceKeyProblem(): string | null {
  const fix = "In Supabase → Project Settings → API Keys, copy the secret key (service_role, or one starting sb_secret_) into SUPABASE_SERVICE_ROLE_KEY in Vercel, then redeploy.";
  if (!SERVICE_KEY) return `SUPABASE_SERVICE_ROLE_KEY isn't set. ${fix}`;
  if (SERVICE_KEY.startsWith("sb_secret_")) return null;
  if (SERVICE_KEY.startsWith("sb_publishable_")) return `SUPABASE_SERVICE_ROLE_KEY is the publishable (public) key, not the secret one. ${fix}`;
  try {
    const role = JSON.parse(Buffer.from(SERVICE_KEY.split(".")[1] ?? "", "base64url").toString("utf8")).role;
    if (role === "service_role") return null;
    return `SUPABASE_SERVICE_ROLE_KEY is the "${role}" (public) key, not the service_role one. ${fix}`;
  } catch {
    return `SUPABASE_SERVICE_ROLE_KEY doesn't look like a Supabase key. ${fix}`;
  }
}

/**
 * serviceKeyProblem, plus a real test: Supabase must accept the key (one from another project,
 * or an old one, looks right but is refused). Returns what's wrong, or null.
 */
export async function serviceKeyWorks(): Promise<string | null> {
  const shape = serviceKeyProblem();
  if (shape) return shape;
  const { error, status } = await admin().from("profiles").select("id").limit(1);
  if (!error) return null;
  const ref = SUPABASE_URL.match(/https:\/\/([^.]+)\./)?.[1];
  const legacy = SERVICE_KEY.startsWith("eyJ");
  // a safe hint of which key Vercel has (the start is the same for every key of that kind)
  const which = legacy
    ? `an older-style key (starts "eyJ…", ${SERVICE_KEY.length} characters)`
    : `a key starting "${SERVICE_KEY.slice(0, 12)}…" (${SERVICE_KEY.length} characters)`;
  const why = [status, error.code, error.message, error.hint].filter(Boolean).join(", ");
  if (error.code === "42501") {
    return "The secret key is right, but the database hasn't given the server access to its tables yet. Run server_access.sql (or the latest supabase/schema.sql) in Supabase → SQL Editor, then tap Check again.";
  }
  const tip = /legacy/i.test(why)
    ? "This project has the older-style keys switched off: use the new secret key (starts sb_secret_) from Supabase → Project Settings → API Keys."
    : `Copy the secret key from this project${ref ? ` (${ref})` : ""}: Supabase → Project Settings → API Keys. Paste it into SUPABASE_SERVICE_ROLE_KEY in Vercel for the Production environment, with no quotes, and redeploy.`;
  return `Supabase refused SUPABASE_SERVICE_ROLE_KEY (${why || "no reason given"}). Vercel has ${which}. ${tip}`;
}

/** Is this signed-in person the site owner? Asked as them, so it works whatever the server key is. */
export async function isOwner(req: Request): Promise<boolean> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const asThem = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { headers: { authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data, error } = await asThem.rpc("is_site_owner");
  if (!error) return data === true;
  // before ai_limits.sql was run: read their own profile instead
  const { data: me } = await asThem.from("profiles").select("can_invite").eq("id", (await asThem.auth.getUser(token)).data.user?.id ?? "").maybeSingle();
  return Boolean((me as { can_invite?: boolean } | null)?.can_invite);
}

/** The signed-in user making the request, or null. */
export async function requestUser(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || !SUPABASE_URL || !SUPABASE_KEY) return null;
  const { data, error } = await createClient(SUPABASE_URL, SUPABASE_KEY).auth.getUser(token);
  return error ? null : data.user;
}

/** Spend so far this calendar month (UTC), in USD. */
export async function spentThisMonth(): Promise<number> {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const { data, error } = await admin().from("ai_usage").select("cost_usd").gte("created_at", start);
  if (error) throw new Error(`Couldn't read AI usage: ${error.message}`);
  return (data ?? []).reduce((s, r: any) => s + Number(r.cost_usd), 0);
}

export async function recordUsage(userId: string, kind: string, cost: number) {
  const { error } = await admin().from("ai_usage").insert({ user_id: userId, kind, cost_usd: Math.round(cost * 1e5) / 1e5 });
  // the AI work is done and paid for either way; make a failed record visible in Vercel's logs
  if (error) console.error("AI usage not recorded:", error.message);
}

type Usage = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  candidatesTokensDetails?: { modality?: string; tokenCount?: number }[];
};

/** Cost of a Nano Banana 2.1 call: $1.50/M input, $7.50/M text+thinking, $30/M image output. */
export function imageCallCost(u?: Usage) {
  if (!u) return REDRAW_RESERVE;
  const imageTokens = u.candidatesTokensDetails?.find((d) => d.modality === "IMAGE")?.tokenCount ?? u.candidatesTokenCount ?? 1120;
  const textTokens = Math.max(0, (u.candidatesTokenCount ?? 0) - imageTokens);
  return (u.promptTokenCount ?? 0) * 1.5e-6 + ((u.thoughtsTokenCount ?? 0) + textTokens) * 7.5e-6 + imageTokens * 30e-6;
}

/** Cost of a vision (Flash) call, estimated generously: $2/M input, $12/M output. */
export function visionCallCost(u?: Usage) {
  if (!u) return 0.005;
  return (u.promptTokenCount ?? 0) * 2e-6 + ((u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0)) * 12e-6;
}

export const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function readImage(req: Request) {
  const form = await req.formData();
  const image = form.get("image");
  if (!(image instanceof Blob)) throw new Error("No image sent.");
  if (image.size > 4_000_000) throw new Error("Image is too large.");
  const base64 = Buffer.from(await image.arrayBuffer()).toString("base64");
  return { form, base64, mimeType: image.type || "image/jpeg" };
}

const monthStart = () => { const n = new Date(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1)).toISOString(); };

/** What this person has used this month (USD). */
export async function spentThisMonthBy(userId: string): Promise<number> {
  const { data, error } = await admin().from("ai_usage").select("cost_usd").eq("user_id", userId).gte("created_at", monthStart());
  if (error) throw new Error(`Couldn't read AI usage: ${error.message}`);
  return (data ?? []).reduce((s, r: any) => s + Number(r.cost_usd), 0);
}

/**
 * This person's monthly allowance in USD, or null for no limit. Set by the site owner in
 * Admin dashboard → AI budget: their own amount, "no limit", or the default for everyone. The owner has
 * no limit unless they give themselves one. (Before the allowance tables exist: no limit.)
 */
export async function allowanceFor(userId: string): Promise<number | null> {
  const db = admin();
  const [{ data: own, error: e1 }, { data: me }] = await Promise.all([
    db.from("ai_limits").select("limit_usd, unlimited").eq("user_id", userId).maybeSingle(),
    db.from("profiles").select("can_invite").eq("id", userId).maybeSingle(),
  ]);
  if (e1) { if (!/ai_limits/.test(e1.message)) console.error("Allowance check:", e1.message); return null; }
  if (own) return own.unlimited ? null : own.limit_usd === null ? null : Number(own.limit_usd);
  if ((me as { can_invite?: boolean } | null)?.can_invite) return null;
  const { data: d } = await db.from("ai_settings").select("default_limit_usd").maybeSingle();
  return d?.default_limit_usd === null || d?.default_limit_usd === undefined ? null : Number(d.default_limit_usd);
}

/** Common checks for AI routes. Returns an error Response, or the user. */
// ── The AI budget ──────────────────────────────────────────────────────────────
//
// Two ways, depending on whether the site owner has entered their Google credits:
//
// WALLET (Admin dashboard → AI budget → Add a top-up): the owner enters each Google AI Studio top-up.
// HangTag counts down from it, oldest top-up first; what's left of a top-up after 12 months
// expires (like Google's prepaid credits). People with an allowance get it every month and
// keep what they don't use for up to 12 months; that's set aside for them. Everyone with no
// limit (the owner, and anyone given "No limit") shares the rest of the wallet.
//
// MONTHLY (before any top-up is entered): AI_MONTHLY_LIMIT_USD in Vercel is the month's
// budget. Allowances are set aside out of it, and they don't carry over.

const MONTHS_KEPT = 12;

type Person = { id: string; can_invite: boolean; created_at?: string };
type LimitRow = { user_id: string; limit_usd: number | null; unlimited: boolean; updated_at?: string };
export type WalletEntry = { id: number; amount_usd: number; kind: "topup" | "correction"; created_at: string };
export type WalletLot = WalletEntry & { left: number; expires_at: string };
export type Wallet = { balance: number; added: number; used: number; expired: number; entries: WalletLot[] };
export type PersonBudget = { allowance: number | null; spentMonth: number; available: number | null; carried: number };

export type BudgetState = {
  mode: "wallet" | "monthly";
  wallet: Wallet | null;
  total: number;       // everyone's spending this month
  reserved: number;    // set aside for people with an allowance (wallet: their savings too)
  people: Map<string, PersonBudget>;
  pool: { spent: number; left: number }; // shared by people with no limit
};

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
const addMonths = (d: Date, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()));
const firstOfMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const monthsBetween = (a: Date, b: Date) => (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();

/** Count the wallet down: top-ups oldest first, each expiring 12 months after it was added. */
export function walletFrom(entries: WalletEntry[], spendByDay: { day: string; cost: number }[], now = new Date()): Wallet {
  type Ev = { t: number; order: number; e?: WalletEntry; cost?: number };
  const evs: Ev[] = [
    ...entries.map((e) => ({ t: new Date(e.created_at).getTime(), order: 0, e })),
    // a day's spending counts at the end of that day (after any top-up made that day)
    ...spendByDay.map((d) => ({ t: new Date(`${d.day}T23:59:59Z`).getTime(), order: 1, cost: Number(d.cost) })),
  ].sort((x, y) => x.t - y.t || x.order - y.order);

  const lots: WalletLot[] = [];
  let used = 0, expired = 0, added = 0, owed = 0;
  const expire = (t: number) => {
    for (const l of lots) if (l.left > 0 && new Date(l.expires_at).getTime() <= t) { expired += l.left; l.left = 0; }
  };
  const take = (amount: number) => {
    for (const l of lots) {
      if (amount <= 0) break;
      const x = Math.min(l.left, amount);
      l.left -= x; amount -= x;
    }
    return amount; // what couldn't be taken
  };
  for (const ev of evs) {
    expire(ev.t);
    if (ev.e) {
      const amt = Number(ev.e.amount_usd);
      if (amt >= 0) {
        if (ev.e.kind === "topup") added += amt;
        const lot = { ...ev.e, amount_usd: amt, left: amt, expires_at: addMonths(new Date(ev.e.created_at), MONTHS_KEPT).toISOString() };
        lots.push(lot);
        if (owed > 0) { const x = Math.min(owed, lot.left); lot.left -= x; owed -= x; } // spending recorded with nothing left
      } else {
        lots.push({ ...ev.e, amount_usd: amt, left: 0, expires_at: ev.e.created_at });
        owed += take(-amt);
      }
    } else if (ev.cost) {
      used += ev.cost;
      owed += take(ev.cost);
    }
  }
  expire(now.getTime());
  const balance = Math.max(0, lots.reduce((s, l) => s + l.left, 0) - owed);
  return { balance, added, used, expired, entries: lots };
}

async function spendByPerson(since: Date): Promise<{ user_id: string | null; month: string; cost: number }[]> {
  const db = admin();
  const r = await db.rpc("ai_spend_by_person", { since: since.toISOString() });
  if (!r.error) return ((r.data ?? []) as { user_id: string | null; month: string; cost: number }[]).map((x) => ({ ...x, month: String(x.month).slice(0, 7), cost: Number(x.cost) }));
  // before ai_wallet.sql: add the rows up here (only reliable below 1000 rows)
  if (!/ai_spend_by_person/.test(r.error.message)) throw new Error(`Couldn't read AI usage: ${r.error.message}`);
  const { data, error } = await db.from("ai_usage").select("user_id, cost_usd, created_at").gte("created_at", since.toISOString());
  if (error) throw new Error(`Couldn't read AI usage: ${error.message}`);
  return ((data ?? []) as { user_id: string | null; cost_usd: number; created_at: string }[])
    .map((x) => ({ user_id: x.user_id, month: x.created_at.slice(0, 7), cost: Number(x.cost_usd) }));
}

/** Everything about this month's AI budget (one look at the database). */
export async function budgetState(now = new Date()): Promise<BudgetState> {
  const db = admin();
  const [members, limits, settings, wallet] = await Promise.all([
    db.from("profiles").select("id, can_invite, created_at").eq("approved", true),
    db.from("ai_limits").select("*"),
    db.from("ai_settings").select("*").maybeSingle(),
    db.from("ai_wallet").select("id, amount_usd, kind, created_at").order("created_at"),
  ]);
  if (members.error) throw new Error(`Couldn't read members: ${members.error.message}`);
  const missing = (e: { message: string } | null) => !!e && /ai_limits|ai_settings|ai_wallet/.test(e.message); // before the SQL was run
  for (const [what, r] of [["Allowances", limits], ["Default allowance", settings], ["Wallet", wallet]] as const) {
    if (r.error && !missing(r.error)) throw new Error(`${what}: ${r.error.message}`);
  }
  const entries = ((wallet.data ?? []) as WalletEntry[]);
  const mode: BudgetState["mode"] = entries.length ? "wallet" : "monthly";
  const thisMonth = firstOfMonth(now);
  const oldest = mode === "wallet" ? addMonths(thisMonth, -(MONTHS_KEPT - 1)) : thisMonth;

  const [byPerson, byDay] = await Promise.all([
    spendByPerson(oldest),
    mode === "wallet"
      ? db.rpc("ai_spend_by_day", { since: entries[0].created_at }).then((r) => {
          if (r.error) throw new Error(`Couldn't read AI usage: ${r.error.message}`);
          return ((r.data ?? []) as { day: string; cost: number }[]);
        })
      : Promise.resolve([]),
  ]);

  // spending by person and month
  const spent = new Map<string, Map<string, number>>();
  let total = 0;
  const now$ = monthKey(now);
  for (const r of byPerson) {
    if (r.month === now$) total += r.cost;
    if (!r.user_id) continue;
    const m = spent.get(r.user_id) ?? new Map<string, number>();
    m.set(r.month, (m.get(r.month) ?? 0) + r.cost);
    spent.set(r.user_id, m);
  }
  const spentSince = (id: string, from: Date) => {
    const k = monthKey(from);
    let t = 0;
    for (const [month, c] of spent.get(id) ?? []) if (month >= k) t += c;
    return t;
  };

  const rows = new Map(((limits.data ?? []) as LimitRow[]).map((l) => [l.user_id, l]));
  const def = (settings.data as { default_limit_usd?: number | null; updated_at?: string } | null);
  const people = new Map<string, PersonBudget>();
  let reserved = 0, spentByAllowances = 0;
  for (const p of (members.data ?? []) as Person[]) {
    const row = rows.get(p.id);
    let allowance: number | null, since: string | undefined;
    if (row) { allowance = row.unlimited || row.limit_usd === null ? null : Number(row.limit_usd); since = row.updated_at; }
    else if (p.can_invite) allowance = null;
    else { allowance = def?.default_limit_usd === null || def?.default_limit_usd === undefined ? null : Number(def.default_limit_usd); since = def?.updated_at; }
    const spentMonth = spentSince(p.id, thisMonth);
    if (allowance === null) { people.set(p.id, { allowance, spentMonth, available: null, carried: 0 }); continue; }

    let available: number, carried = 0, spentOwn: number;
    if (mode === "wallet") {
      // every month since the allowance began (at most the last 12), less what they've spent since
      const began = [since, p.created_at].filter(Boolean).map((d) => new Date(d!).getTime());
      const start = firstOfMonth(new Date(Math.max(oldest.getTime(), ...began)));
      const months = monthsBetween(start, thisMonth) + 1;
      spentOwn = spentSince(p.id, start);
      available = Math.max(0, allowance * months - spentOwn);
      carried = Math.max(0, Math.min(available, allowance * (months - 1) - (spentOwn - spentMonth)));
    } else {
      spentOwn = spentMonth;
      available = Math.max(0, allowance - spentMonth);
    }
    reserved += available;
    spentByAllowances += Math.min(spentMonth, mode === "wallet" ? spentMonth : allowance);
    people.set(p.id, { allowance, spentMonth, available, carried });
  }

  const w = mode === "wallet" ? walletFrom(entries, byDay, now) : null;
  const poolSpent = Math.max(0, total - spentByAllowances);
  const poolLeft = w ? Math.max(0, w.balance - reserved) : Math.max(0, MONTHLY_LIMIT - (reserved + spentByAllowances) - poolSpent);
  return { mode, wallet: w, total, reserved: w ? reserved : reserved + spentByAllowances, people, pool: { spent: poolSpent, left: poolLeft } };
}

/** What one person can use now. `spent` is this month's; `left` is what they can still use. */
export type Budget = {
  personal: boolean; // their own allowance (true) or the shared pool (false)
  spent: number; left: number; limit: number; // limit = spent + left (for "x of y")
  carried: number;   // wallet: saved up from earlier months
  total: number; reserved: number; mode: BudgetState["mode"];
};

export function budgetOf(st: BudgetState, userId: string): Budget {
  const me = st.people.get(userId) ?? { allowance: null, spentMonth: 0, available: null, carried: 0 };
  const base = { total: st.total, reserved: st.reserved, mode: st.mode };
  if (me.available !== null) {
    // their own: never more than is actually in the wallet (or left of the month's budget)
    const cap = st.wallet ? st.wallet.balance : Math.max(0, MONTHLY_LIMIT - st.total);
    const left = Math.min(me.available, cap);
    return { ...base, personal: true, spent: me.spentMonth, left, limit: me.spentMonth + left, carried: me.carried };
  }
  return { ...base, personal: false, spent: st.pool.spent, left: st.pool.left, limit: st.pool.spent + st.pool.left, carried: 0 };
}

export async function budgetFor(userId: string): Promise<Budget> {
  return budgetOf(await budgetState(), userId);
}

export async function guard(req: Request, reserve: number) {
  if (!aiConfigured()) return { error: json({ error: "AI isn't set up on this site." }, 501) };
  const user = await requestUser(req);
  if (!user) return { error: json({ error: "Sign in first." }, 401) };
  // Only members who joined with an invite can use AI (it's billed to the site owner).
  const { data: me, error: meErr } = await admin().from("profiles").select("approved").eq("id", user.id).maybeSingle();
  if (meErr) console.error("Member check:", meErr.message);
  // (no profile at all counts as not approved: every account gets one when it signs up)
  if (!meErr && (!me || (me as { approved?: boolean }).approved !== true)) {
    return { error: json({ error: "Join with an invite code to use AI.", code: "invite" }, 403) };
  }
  // their own allowance, or (with no limit) the shared pool: what's left after everyone's allowances
  const budget = await budgetFor(user.id);
  if (budget.left < reserve) {
    return { error: json({ error: budget.personal
      ? "You've used your AI allowance for this month. HangTag will use the free on-device method until next month."
      : "This month's AI budget is used up. HangTag will use the free on-device method until next month.", code: "budget" }, 402) };
  }
  return { user };
}

export function friendlyGeminiError(err: unknown) {
  const msg = String((err as any)?.message ?? err);
  if (/API key|PERMISSION_DENIED|401|403/i.test(msg)) return "The Gemini API key was rejected. Check GEMINI_API_KEY in Vercel.";
  if (/billing|FAILED_PRECONDITION/i.test(msg)) return "Gemini needs billing turned on for this API key's project.";
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) return "Gemini is busy or over its limit right now. Try again in a minute.";
  if (/SAFETY|blocked/i.test(msg)) return "Gemini declined this photo.";
  return `Gemini error: ${msg.slice(0, 180)}`;
}
