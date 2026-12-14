import "server-only";
import { admin } from "./ai";
import { listObjects, r2Configured } from "./r2";

// How close HangTag is to the free plans' limits. Sizes are measured directly; the limits are
// the free plans' (change them with these settings in Vercel if you upgrade a plan):
//   SUPABASE_DB_LIMIT_MB (500), SUPABASE_STORAGE_LIMIT_MB (1024), R2_STORAGE_LIMIT_GB (10)
// Things the services don't let an app measure (data transfer, Vercel's function time) aren't here:
// those are on each service's own usage page.

export type Limit = { id: string; name: string; used: number; limit: number; note: string };
export const WARN_AT = 0.8;

const num = (v: string | undefined, d: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const MB = 1024 * 1024, GB = 1024 * MB;

export async function planLimits(): Promise<{ limits: Limit[]; problems: string[] }> {
  const limits: Limit[] = [], problems: string[] = [];
  const { data, error } = await admin().rpc("plan_usage");
  if (error) problems.push(/plan_usage/.test(error.message) ? "Run supabase/account_polls_limits.sql to measure the database." : error.message);
  else {
    const u = data as { db_bytes: number; storage_bytes: number; storage_files: number };
    limits.push({ id: "db", name: "Supabase database", used: u.db_bytes, limit: num(process.env.SUPABASE_DB_LIMIT_MB, 500) * MB, note: "Clothes, outfits and everything else except photos." });
    limits.push({ id: "storage", name: "Supabase file storage", used: u.storage_bytes, limit: num(process.env.SUPABASE_STORAGE_LIMIT_MB, 1024) * MB, note: `${u.storage_files} files. Photos not yet moved to Cloudflare.` });
  }
  if (r2Configured()) {
    try {
      const files = await listObjects("");
      limits.push({ id: "r2", name: "Cloudflare photo storage", used: files.reduce((s, f) => s + f.size, 0), limit: num(process.env.R2_STORAGE_LIMIT_GB, 10) * GB, note: `${files.length} files.` });
    } catch (e) { problems.push(`Cloudflare: ${(e as Error).message}`); }
  }
  return { limits, problems };
}

export const size = (bytes: number) =>
  bytes >= GB ? `${(bytes / GB).toFixed(bytes >= 10 * GB ? 0 : 1)} GB` : bytes >= MB ? `${Math.round(bytes / MB)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
