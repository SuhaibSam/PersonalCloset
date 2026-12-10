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
 * Me → AI budget: their own amount, "no limit", or the default for everyone. The owner has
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
export async function guard(req: Request, reserve: number) {
  if (!aiConfigured()) return { error: json({ error: "AI isn't set up on this site." }, 501) };
  const user = await requestUser(req);
  if (!user) return { error: json({ error: "Sign in first." }, 401) };
  // Only members who joined with an invite can use AI (it's billed to the site owner).
  const { data: me, error: meErr } = await admin().from("profiles").select("approved").eq("id", user.id).maybeSingle();
  if (meErr) console.error("Member check:", meErr.message);
  if (!meErr && me && (me as { approved?: boolean }).approved === false) {
    return { error: json({ error: "Join with an invite code to use AI.", code: "invite" }, 403) };
  }
  const spent = await spentThisMonth();
  if (spent + reserve > MONTHLY_LIMIT) {
    return { error: json({ error: "This month's AI budget is used up. HangTag will use the free on-device method until next month.", code: "budget" }, 402) };
  }
  // their own allowance, if the site owner set one
  const allowance = await allowanceFor(user.id);
  if (allowance !== null && (await spentThisMonthBy(user.id)) + reserve > allowance) {
    return { error: json({ error: "You've used your AI allowance for this month. HangTag will use the free on-device method until next month.", code: "budget" }, 402) };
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
