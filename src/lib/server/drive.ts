import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { admin } from "./ai";
import { readPhoto } from "./photos";
import { backupTexts, photoJobs } from "@/lib/backupFormat";
import type { Item, Outfit, OutfitWear } from "@/lib/types";
import type { Design } from "@/lib/designs";

// Automatic backups to each person's own Google Drive (only for people who turn them on).
// HangTag asks Google for the "drive.file" permission: it can only see and change the files it
// made itself (the "HangTag backup" folder), nothing else in the Drive.
//
// Set in Vercel: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (an OAuth "Web application" client in
// Google Cloud, with https://<site>/api/drive/callback as an authorised redirect URI and the
// Google Drive API turned on). The backup copies only what changed since last time, a batch at a
// time, so a big closet finishes over a few runs.

const CLIENT_ID = (process.env.GOOGLE_CLIENT_ID ?? "").trim();
const CLIENT_SECRET = (process.env.GOOGLE_CLIENT_SECRET ?? "").trim();
const SCOPE = "https://www.googleapis.com/auth/drive.file openid email";
const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
export const WEEK = 7 * 86_400_000;

export const driveConfigured = () => Boolean(CLIENT_ID && CLIENT_SECRET);

// ── Keeping the Google permission secret ─────────────────────────────────────

const key = () => createHash("sha256").update(`hangtag-drive-v1:${process.env.DRIVE_TOKEN_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ""}`).digest();

export function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), data]).toString("base64url")}`;
}

export function unseal(sealed: string): string | null {
  try {
    const raw = Buffer.from(sealed.replace(/^v1\./, ""), "base64url");
    const d = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch { return null; }
}

/** A signed note of who asked to connect, so the reply from Google can't be pinned on someone else. */
export function makeState(userId: string, app: boolean) {
  const body = Buffer.from(JSON.stringify({ u: userId, a: app ? 1 : 0, e: Date.now() + 15 * 60_000 })).toString("base64url");
  return `${body}.${createHmac("sha256", key()).update(body).digest("base64url")}`;
}

export function readState(state: string): { userId: string; app: boolean } | null {
  const [body, sig] = state.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", key()).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const j = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof j.u !== "string" || Date.now() > j.e) return null;
    return { userId: j.u, app: j.a === 1 };
  } catch { return null; }
}

// ── Google sign-in for Drive ─────────────────────────────────────────────────

export const redirectUri = (origin: string) => `${origin}/api/drive/callback`;

export function authUrl(origin: string, state: string) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: redirectUri(origin), response_type: "code", scope: SCOPE,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  }).toString();
  return u.toString();
}

export async function exchangeCode(code: string, origin: string) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: redirectUri(origin), grant_type: "authorization_code" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error(j.error_description ?? j.error ?? `Google answered ${r.status}`), { code: String(j.error ?? "") });
  let email: string | null = null;
  try { email = JSON.parse(Buffer.from(String(j.id_token).split(".")[1], "base64url").toString("utf8")).email ?? null; } catch { /* no email */ }
  return { access: j.access_token as string, refresh: (j.refresh_token as string | undefined) ?? null, email, scope: String(j.scope ?? "") };
}

export class DriveGone extends Error {}

async function accessToken(refresh: string) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refresh, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: "refresh_token" }),
  });
  const j = await r.json().catch(() => ({}));
  if (j.error === "invalid_grant" || j.error === "unauthorized_client") throw new DriveGone("Google Drive access was removed. Connect it again to keep backing up.");
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in failed: ${j.error_description ?? j.error ?? r.status}`);
  return j.access_token as string;
}

export async function revoke(refresh: string) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: "POST" }).catch(() => {});
}

// ── Drive ────────────────────────────────────────────────────────────────────

class Drive {
  constructor(private token: string) {}
  private async call(url: string, init: RequestInit = {}) {
    const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) }, cache: "no-store" });
    if (r.status === 401) throw new DriveGone("Google Drive access was removed. Connect it again to keep backing up.");
    return r;
  }
  async alive(id: string) {
    const r = await this.call(`${DRIVE}/files/${encodeURIComponent(id)}?fields=id,trashed`);
    if (r.status === 404) return false;
    if (!r.ok) throw new Error(`Google Drive answered ${r.status}`);
    return !(await r.json()).trashed;
  }
  async folder(name: string, parent?: string) {
    const r = await this.call(`${DRIVE}/files?fields=id`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) }),
    });
    if (!r.ok) throw new Error(`Couldn't make a folder in Google Drive (${r.status}): ${(await r.text()).slice(0, 200)}`);
    return (await r.json()).id as string;
  }
  async upload(name: string, parent: string, data: Buffer, type: string) {
    const b = `hangtag${randomBytes(8).toString("hex")}`;
    const body = Buffer.concat([
      Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent] })}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`),
      data, Buffer.from(`\r\n--${b}--`),
    ]);
    const r = await this.call(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
      method: "POST", headers: { "content-type": `multipart/related; boundary=${b}`, "content-length": String(body.length) }, body: new Uint8Array(body),
    });
    if (!r.ok) throw new Error(`Couldn't save to Google Drive (${r.status}): ${(await r.text()).slice(0, 200)}`);
    return (await r.json()).id as string;
  }
  /** Replace a file's contents; false if the file isn't there any more. */
  async replace(id: string, data: Buffer, type: string) {
    const r = await this.call(`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, {
      method: "PATCH", headers: { "content-type": type, "content-length": String(data.length) }, body: new Uint8Array(data),
    });
    if (r.status === 404) return false;
    if (!r.ok) throw new Error(`Couldn't update the backup in Google Drive (${r.status})`);
    return true;
  }
  /** Every file HangTag made in this Drive (drive.file only ever shows those). */
  async listAll() {
    const out: { id: string; name: string; mimeType: string; parents?: string[]; modifiedTime?: string }[] = [];
    let page = "";
    do {
      const u = new URL(`${DRIVE}/files`);
      u.search = new URLSearchParams({ q: "trashed=false", pageSize: "1000", spaces: "drive", fields: "nextPageToken,files(id,name,mimeType,parents,modifiedTime)", ...(page ? { pageToken: page } : {}) }).toString();
      const r = await this.call(u.toString());
      if (!r.ok) throw new Error(`Couldn't read Google Drive (${r.status})`);
      const j = await r.json();
      out.push(...(j.files ?? []));
      page = j.nextPageToken ?? "";
    } while (page && out.length < 50_000);
    return out;
  }
  async download(id: string) {
    const r = await this.call(`${DRIVE}/files/${encodeURIComponent(id)}?alt=media`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Couldn't read from Google Drive (${r.status})`);
    return { data: Buffer.from(await r.arrayBuffer()), type: r.headers.get("content-type") ?? "application/octet-stream" };
  }
  /** Move/rename (a piece was renamed, so its folder name changed). */
  async move(id: string, name: string, to: string, from: string) {
    const r = await this.call(`${DRIVE}/files/${encodeURIComponent(id)}?addParents=${encodeURIComponent(to)}&removeParents=${encodeURIComponent(from)}&fields=id`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }),
    });
    return r.ok;
  }
}

const FOLDER = "application/vnd.google-apps.folder";
export type Tree = Map<string, { id: string; folder: boolean; parent: string }>; // "photos/Blue shirt 1a2b3c/cut-out.png" → file

/**
 * The "HangTag backup" folder in this Drive and everything in it, by path. Finds it even when
 * HangTag doesn't know it (a new account, or after reconnecting): the newest one with closet.json.
 */
async function findBackup(drive: Drive, known?: string | null): Promise<{ root: string; tree: Tree } | null> {
  const all = await drive.listAll();
  const byId = new Map(all.map((f) => [f.id, f]));
  const pathOf = (id: string): { root: string; path: string } | null => {
    const parts: string[] = [];
    let f = byId.get(id);
    while (f) {
      const parent = f.parents?.[0];
      if (!parent || !byId.has(parent)) return f.mimeType === FOLDER && f.name === "HangTag backup" ? { root: f.id, path: parts.join("/") } : null;
      parts.unshift(f.name);
      f = byId.get(parent);
    }
    return null;
  };
  const trees = new Map<string, Tree>();
  for (const f of all) {
    const at = pathOf(f.id);
    if (!at || !at.path) continue;
    if (!trees.has(at.root)) trees.set(at.root, new Map());
    trees.get(at.root)!.set(at.path, { id: f.id, folder: f.mimeType === FOLDER, parent: f.parents![0] });
  }
  if (known && byId.has(known)) return { root: known, tree: trees.get(known) ?? new Map() };
  const withList = [...trees.entries()].filter(([, t]) => t.has("closet.json"))
    .sort(([a], [b]) => (byId.get(b)!.modifiedTime ?? "").localeCompare(byId.get(a)!.modifiedTime ?? ""));
  if (withList.length) return { root: withList[0][0], tree: withList[0][1] };
  return null;
}

/** Google Drive for this person (their own permission). */
async function driveFor(userId: string) {
  const { data: row } = await admin().from("drive_backups").select("*").eq("user_id", userId).maybeSingle<BackupRow>();
  if (!row) throw new DriveGone("Connect Google Drive first.");
  const refresh = unseal(row.token);
  if (!refresh) throw new DriveGone("Connect Google Drive again.");
  return { drive: new Drive(await accessToken(refresh)), row };
}

/** For "Restore from Google Drive": the backup's closet.json, and every file in it by path. */
export async function backupManifest(userId: string) {
  const { drive, row } = await driveFor(userId);
  const found = await findBackup(drive, row.folder_id);
  const list = found?.tree.get("closet.json");
  if (!found || !list) return null;
  const json = await drive.download(list.id);
  if (!json) return null;
  const files: Record<string, string> = {};
  for (const [path, f] of found.tree) if (!f.folder && path !== "closet.json") files[path] = f.id;
  return { json: json.data.toString("utf8"), files };
}

/** One file of the backup. (drive.file means this can only ever be a file HangTag made in their own Drive.) */
export async function backupFile(userId: string, id: string) {
  const { drive } = await driveFor(userId);
  return drive.download(id);
}

// ── The backup ───────────────────────────────────────────────────────────────

type State = {
  folders?: Record<string, string>; // "photos", "photos/Blue shirt 1a2b3c" … → Drive folder id
  files?: Record<string, { id: string; name: string; parent: string }>; // stored photo → its copy in Drive
  texts?: Record<string, string>; // "closet.json" … → Drive file id
};
export type BackupRow = {
  user_id: string; enabled: boolean; token: string; email: string | null; folder_id: string | null;
  state: State; last_done_at: string | null; last_error: string | null;
};
export type Progress = { done: boolean; copied: number; total: number; left: number; failed: number };

const typeOf = (name: string) => /\.png$/i.test(name) ? "image/png" : /\.webp$/i.test(name) ? "image/webp" : /\.jpe?g$/i.test(name) ? "image/jpeg" : "application/octet-stream";

/**
 * Copy what's new or changed to this person's Drive, until `deadline` (ms). Safe to stop and repeat.
 * `quick`: "Back up now" asks every few seconds so the count on screen keeps moving.
 */
export async function runBackup(userId: string, deadline: number, quick = false): Promise<Progress> {
  const stopAt = deadline - (quick ? 1_500 : 8_000); // room to save progress before the time is up
  const db = admin();
  const { data: row } = await db.from("drive_backups").select("*").eq("user_id", userId).maybeSingle<BackupRow>();
  if (!row || !row.enabled) return { done: true, copied: 0, total: 0, left: 0, failed: 0 };
  const save = (patch: Partial<BackupRow>) => db.from("drive_backups").update({ ...patch, updated_at: new Date().toISOString() }).eq("user_id", userId);
  let state: State = row.state ?? {};

  try {
    const refresh = unseal(row.token);
    if (!refresh) throw new DriveGone("Connect Google Drive again to keep backing up.");
    const drive = new Drive(await accessToken(refresh));

    // the "HangTag backup" folder: the known one, else one already in the Drive (from before
    // reconnecting, or another account), else a new one
    let root = row.folder_id;
    let adopt: Tree | null = null;
    if (!root || !(await drive.alive(root))) {
      const found = await findBackup(drive);
      root = found?.root ?? await drive.folder("HangTag backup");
      adopt = found?.tree ?? null;
      state = {};
      await save({ folder_id: root, state });
    }
    const folders = (state.folders ??= {});
    const files = (state.files ??= {});
    const texts = (state.texts ??= {});
    // folders are made when first needed; one at a time per folder, so none is made twice
    const making = new Map<string, Promise<string>>();
    const folderFor = (path: string): Promise<string> => {
      if (folders[path]) return Promise.resolve(folders[path]);
      if (!making.has(path)) {
        making.set(path, (async () => {
          const i = path.lastIndexOf("/");
          const parent = i < 0 ? root! : await folderFor(path.slice(0, i));
          folders[path] = await drive.folder(path.slice(i + 1), parent);
          return folders[path];
        })());
      }
      return making.get(path)!;
    };

    const [{ data: items }, { data: outfits }, { data: designs }, { data: wears }, { data: profile }, { data: selfies }] = await Promise.all([
      db.from("items").select("*").eq("owner_id", userId).is("deleted_at", null).order("created_at"),
      db.from("outfits").select("*").eq("owner_id", userId).is("deleted_at", null).order("created_at"),
      db.from("designs").select("*").eq("owner_id", userId).order("created_at"),
      db.from("outfit_wears").select("*").eq("owner_id", userId).order("day"),
      db.from("profiles").select("username, display_name").eq("id", userId).maybeSingle(),
      db.from("wear_selfies").select("id, day, title, path").eq("owner_id", userId).order("day"),
    ]);
    const { jobs, itemFolders, designFolders } = photoJobs((items ?? []) as Item[], (designs ?? []) as Design[], false, selfies ?? []);
    if (adopt) {
      // pick up what's already there, so nothing is copied twice
      for (const [path, f] of adopt) {
        if (f.folder) folders[path] = f.id;
        else if (["closet.json", "closet.csv", "READ ME.txt"].includes(path)) texts[path] = f.id;
      }
      for (const j of jobs) { const f = adopt.get(j.name); if (f && !f.folder) files[j.path] = { id: f.id, name: j.name, parent: f.parent }; }
    }
    const todo = jobs.filter((j) => files[j.path]?.name !== j.name);
    let copied = 0, failed = 0, i = 0, sinceSave = 0;

    // a few at a time
    const worker = async () => {
      while (i < todo.length && Date.now() < stopAt) {
        const j = todo[i++];
        await folderFor(j.folder);
        const base = j.name.slice(j.name.lastIndexOf("/") + 1);
        const had = files[j.path];
        if (had && (await drive.move(had.id, base, folders[j.folder], had.parent))) {
          files[j.path] = { id: had.id, name: j.name, parent: folders[j.folder] };
        } else {
          const blob = await readPhoto(j.path).catch(() => null);
          if (!blob) { failed++; continue; }
          const id = await drive.upload(base, folders[j.folder], Buffer.from(await blob.arrayBuffer()), blob.type || typeOf(base));
          files[j.path] = { id, name: j.name, parent: folders[j.folder] };
        }
        copied++;
        if (++sinceSave >= (quick ? 5 : 15)) { sinceSave = 0; await save({ state }); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    const left = jobs.filter((j) => files[j.path]?.name !== j.name).length - failed;

    if (left > 0) {
      await save({ state, last_error: null });
      return { done: false, copied, total: jobs.length, left, failed };
    }

    // an empty closet never replaces a backup (e.g. a new account, before restoring from it)
    if (!(items ?? []).length && !(outfits ?? []).length && !(designs ?? []).length && texts["closet.json"]) {
      await save({ state, last_done_at: new Date().toISOString(), last_error: null });
      return { done: true, copied, total: 0, left: 0, failed };
    }

    // everything's copied: now the lists (they say which photos belong to which piece)
    const t = backupTexts({
      items: (items ?? []) as Item[], outfits: (outfits ?? []) as Outfit[], designs: (designs ?? []) as Design[],
      wears: (wears ?? []) as OutfitWear[], profile, itemFolders, designFolders, where: "drive",
    });
    for (const [name, text, type] of [["closet.json", t.json, "application/json"], ["closet.csv", t.csv, "text/csv"], ["READ ME.txt", t.readme, "text/plain"]] as const) {
      const data = Buffer.from(text, "utf8");
      if (!texts[name] || !(await drive.replace(texts[name], data, type))) texts[name] = await drive.upload(name, root, data, type);
    }
    await save({ state, last_done_at: new Date().toISOString(), last_error: failed ? `${failed} photo(s) couldn't be read, so they aren't in the backup.` : null });
    return { done: true, copied, total: jobs.length, left: 0, failed };
  } catch (e) {
    const gone = e instanceof DriveGone;
    // keep what was copied so far, so it isn't copied twice
    await save({ state, last_error: (e as Error).message.slice(0, 300), ...(gone ? { enabled: false } : {}) });
    throw e;
  }
}
