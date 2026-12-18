import "server-only";
import { gunzipSync, gzipSync } from "node:zlib";
import { admin } from "./ai";
import { deleteObject, getObject, listObjects, putObject, r2Configured } from "./r2";

// Nightly database backup. The free Supabase plan keeps no backups you can restore yourself, so
// every night (the 22:00 UTC run of the hourly job, 2am in Dubai) every table is copied, as one
// gzipped JSON file, to Cloudflare under _backups/ (outside everyone's photo folders, so no one's
// photo links can reach it). The last 14 are kept. Photos aren't in it: they're already in Cloudflare.
//
// Restoring only brings back rows that are missing (a deleted piece, a lost outfit): rows that
// exist now are never overwritten, so newer changes are safe. It can be limited to one person.

export const BACKUP_PREFIX = "_backups/";
export const KEEP = 14;

// parents before children, so restored rows find what they point to. [table, order by, owner column]
const TABLES: [string, string[], string | null][] = [
  ["profiles", ["id"], "id"],
  ["body_profiles", ["user_id"], "user_id"],
  ["user_prefs", ["user_id"], "user_id"],
  ["ai_limits", ["user_id"], "user_id"],
  ["drive_backups", ["user_id"], "user_id"],
  ["items", ["id"], "owner_id"],
  ["item_repairs", ["item_id"], "owner_id"],
  ["outfits", ["id"], "owner_id"],
  ["hijab_styles", ["id"], "owner_id"],
  ["outfit_styles", ["outfit_id"], "owner_id"],
  ["designs", ["id"], "owner_id"],
  ["friendships", ["id"], "requester_id"],
  ["partnerships", ["id"], "requester_id"],
  ["outfit_wears", ["id"], "owner_id"],
  ["wear_log", ["item_id", "day"], "owner_id"],
  ["wear_selfies", ["id"], "owner_id"],
  ["polls", ["id"], "owner_id"],
  ["poll_options", ["poll_id", "idx"], null],
  ["poll_voters", ["poll_id", "user_id"], null],
  ["poll_votes", ["poll_id", "voter_id"], null],
  ["invites", ["code"], null],
  ["photos_r2", ["path"], null],
  ["push_tokens", ["token"], "user_id"],
  ["ai_settings", ["id"], null],
  // records with numbered ids: kept in the backup for reference, not restored
  ["ai_usage", ["id"], null],
  ["ai_wallet", ["id"], null],
  ["feedback", ["id"], null],
  ["error_reports", ["id"], null],
];
const NOT_RESTORED = new Set(["ai_usage", "ai_wallet", "feedback", "error_reports", "invites", "ai_settings"]);

export type BackupFile = { key: string; day: string; size: number };
type Dump = { app: "hangtag-db"; version: 1; at: string; tables: Record<string, Record<string, unknown>[]>; problems: string[] };

async function readAll(table: string, order: string[]) {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; from < 2_000_000; from += 1000) {
    let q = admin().from(table).select("*");
    for (const o of order) q = q.order(o, { ascending: true });
    const { data, error } = await q.range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

/** Copies every table to Cloudflare and removes copies beyond the newest 14. */
export async function backupDatabase(now = new Date()) {
  if (!r2Configured()) throw new Error("Cloudflare isn't set up, so there's nowhere to keep the backup.");
  const dump: Dump = { app: "hangtag-db", version: 1, at: now.toISOString(), tables: {}, problems: [] };
  let rows = 0;
  for (const [t, order] of TABLES) {
    try { dump.tables[t] = await readAll(t, order); rows += dump.tables[t].length; }
    catch (e) { dump.problems.push((e as Error).message); } // a missing table shouldn't stop the rest
  }
  if (!dump.tables.profiles || !dump.tables.items) throw new Error(`The backup couldn't read the main tables: ${dump.problems.join("; ")}`);
  const gz = gzipSync(Buffer.from(JSON.stringify(dump)));
  const key = `${BACKUP_PREFIX}db-${now.toISOString().slice(0, 10)}.json.gz`;
  await putObject(key, gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength) as ArrayBuffer, "application/gzip");
  const files = await listBackups();
  for (const old of files.slice(KEEP)) await deleteObject(old.key);
  return { key, rows, bytes: gz.byteLength, problems: dump.problems };
}

/** Newest first. */
export async function listBackups(): Promise<BackupFile[]> {
  if (!r2Configured()) return [];
  const files = await listObjects(BACKUP_PREFIX);
  return files
    .map((f) => ({ key: f.key, size: f.size, day: /db-(\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(f.key)?.[1] ?? "" }))
    .filter((f) => f.day)
    .sort((a, b) => b.day.localeCompare(a.day));
}

export const validBackupKey = (key: unknown): key is string =>
  typeof key === "string" && /^_backups\/db-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(key);

async function readBackup(key: string): Promise<Dump> {
  const blob = await getObject(key);
  if (!blob) throw new Error("That backup isn't there any more.");
  const dump = JSON.parse(gunzipSync(Buffer.from(await blob.arrayBuffer())).toString("utf8")) as Dump;
  if (dump.app !== "hangtag-db" || dump.version !== 1 || typeof dump.tables !== "object") throw new Error("That file isn't a HangTag backup.");
  return dump;
}

export type RestoreResult = { day: string; checked: number; restored: number; skipped: number; tables: Record<string, number> };

/** Brings back rows from a backup that are missing now (optionally just one person's). */
export async function restoreMissing(key: string, onlyUser: string | null): Promise<RestoreResult> {
  const dump = await readBackup(key);
  const db = admin();
  const result: RestoreResult = { day: dump.at.slice(0, 10), checked: 0, restored: 0, skipped: 0, tables: {} };
  const mine = onlyUser ? new Set<string>() : null; // the person's items/outfits/polls, for the tables without an owner column
  for (const [t, order, ownerCol] of TABLES) {
    if (NOT_RESTORED.has(t)) continue;
    let rows = dump.tables[t] ?? [];
    if (onlyUser) {
      if (t === "push_tokens" || t === "photos_r2") continue;
      if (ownerCol) rows = rows.filter((r) => r[ownerCol] === onlyUser || (t === "friendships" || t === "partnerships" ? r.addressee_id === onlyUser : false));
      else rows = rows.filter((r) => mine!.has(String(r.poll_id)));
      if (t === "polls") rows.forEach((r) => mine!.add(String(r.id)));
    }
    result.checked += rows.length;
    let n = 0;
    const key = order.join(",");
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const { error, count } = await db.from(t).upsert(chunk, { onConflict: key, ignoreDuplicates: true, count: "exact" });
      if (!error) { n += count ?? 0; continue; }
      // one bad row (its person was deleted, say) fails the whole batch: try them one by one
      for (const row of chunk) {
        const { error: e1, count: c1 } = await db.from(t).upsert(row, { onConflict: key, ignoreDuplicates: true, count: "exact" });
        if (e1) result.skipped++; else n += c1 ?? 0;
      }
    }
    result.restored += n;
    if (n) result.tables[t] = n;
  }
  return result;
}
