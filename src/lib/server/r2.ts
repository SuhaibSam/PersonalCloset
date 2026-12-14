import "server-only";
import { AwsClient } from "aws4fetch";

// Cloudflare R2 (S3-compatible) for photos: 10 GB free, downloads free.
// Set in Vercel: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
// Until they're set, photos stay in Supabase Storage and everything works as before.

// Forgiving about what's pasted: quotes, spaces, or a whole address copied from Cloudflare
// ("https://<id>.r2.cloudflarestorage.com/…") all work. The Account ID is 32 letters/digits.
const clean = (v?: string) => (v ?? "").replace(/["'\s]/g, "");
const RAW_ACCOUNT = clean(process.env.R2_ACCOUNT_ID);
const ACCOUNT = RAW_ACCOUNT.match(/[0-9a-f]{32}/i)?.[0]?.toLowerCase() ?? RAW_ACCOUNT;
const EU = /\.eu\.r2\./i.test(RAW_ACCOUNT) || /\.eu\.r2\./i.test(process.env.R2_ENDPOINT ?? "");
const KEY_ID = clean(process.env.R2_ACCESS_KEY_ID);
const SECRET = clean(process.env.R2_SECRET_ACCESS_KEY);
// the bucket's name, even if its address was pasted
const BUCKET_NAME = clean(process.env.R2_BUCKET).replace(/^https?:\/\/[^/]+\//i, "").replace(/\/.*$/, "");
// Optional: a different address (e.g. an EU bucket: https://<account>.eu.r2.cloudflarestorage.com)
const ENDPOINT = (clean(process.env.R2_ENDPOINT) || `https://${ACCOUNT}.${EU ? "eu." : ""}r2.cloudflarestorage.com`).replace(/\/+$/, "");

export const r2Configured = () => Boolean(ACCOUNT && KEY_ID && SECRET && BUCKET_NAME);

let client: AwsClient | null = null;
const aws = () => (client ??= new AwsClient({ accessKeyId: KEY_ID, secretAccessKey: SECRET, service: "s3", region: "auto" }));

/** The object's address. Each part of the path is encoded; the slashes between folders are kept. */
export const objectUrl = (path: string) =>
  `${ENDPOINT}/${encodeURIComponent(BUCKET_NAME)}/${path.split("/").map(encodeURIComponent).join("/")}`;

/** A link anyone holding it can open for `seconds` (max 7 days). */
export async function signedGet(path: string, seconds: number): Promise<string> {
  const u = new URL(objectUrl(path));
  u.searchParams.set("X-Amz-Expires", String(Math.min(seconds, 604800)));
  const req = await aws().sign(u.toString(), { method: "GET", aws: { signQuery: true } });
  return req.url;
}

/** A link the phone uploads one photo to (this exact type and size), valid for 15 minutes. */
export async function signedPut(path: string, type: string, size: number): Promise<string> {
  const u = new URL(objectUrl(path));
  u.searchParams.set("X-Amz-Expires", "900");
  const req = await aws().sign(u.toString(), {
    method: "PUT", headers: { "content-type": type, "content-length": String(size) },
    aws: { signQuery: true, allHeaders: true },
  });
  return req.url;
}

/** Signs and sends one request to R2. The body goes as plain bytes with its length set,
 *  because Next.js's fetch turns a pre-built Request's body into a stream without a size,
 *  which R2 refuses (411 MissingContentLength). */
async function send(url: string, init: { method?: string; body?: Blob | ArrayBuffer; headers?: Record<string, string> } = {}) {
  const bytes = init.body === undefined ? undefined
    : new Uint8Array(init.body instanceof Blob ? await init.body.arrayBuffer() : init.body);
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { ...init.headers };
  if (method === "PUT" || method === "POST") headers["content-length"] = String(bytes?.byteLength ?? 0);
  const signed = await aws().sign(url, { method, headers, body: bytes });
  return fetch(signed.url, { method, headers: signed.headers, body: bytes, cache: "no-store" });
}

export async function putObject(path: string, body: Blob | ArrayBuffer, type: string) {
  const r = await send(objectUrl(path), { method: "PUT", body, headers: { "content-type": type } });
  if (!r.ok) throw new Error(`Cloudflare upload failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
}

export async function getObject(path: string): Promise<Blob | null> {
  const r = await send(objectUrl(path));
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Cloudflare download failed (${r.status})`);
  return new Blob([await r.arrayBuffer()], { type: r.headers.get("content-type") ?? "application/octet-stream" });
}

/** Is this photo really in Cloudflare? (Checked before deleting any other copy of it.) */
export async function headObject(path: string): Promise<boolean> {
  const r = await send(objectUrl(path), { method: "HEAD" });
  if (r.status === 404) return false;
  if (!r.ok) throw new Error(`Cloudflare check failed (${r.status})`);
  return true;
}

export async function deleteObject(path: string) {
  const r = await send(objectUrl(path), { method: "DELETE" });
  if (!r.ok && r.status !== 404) throw new Error(`Cloudflare delete failed (${r.status})`);
}

/** Every file under a folder ("" for the whole bucket), with its size. 1,000 per request. */
export async function listObjects(prefix: string): Promise<{ key: string; size: number }[]> {
  const out: { key: string; size: number }[] = [];
  let token: string | null = null;
  for (let page = 0; page < 200; page++) {
    const q = new URLSearchParams({ "list-type": "2", "max-keys": "1000", ...(prefix ? { prefix } : {}), ...(token ? { "continuation-token": token } : {}) });
    const r = await send(`${ENDPOINT}/${encodeURIComponent(BUCKET_NAME)}?${q}`, { method: "GET" });
    if (!r.ok) throw new Error(`Cloudflare list failed (${r.status})`);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = m[1].match(/<Key>([\s\S]*?)<\/Key>/)?.[1], size = m[1].match(/<Size>(\d+)<\/Size>/)?.[1];
      if (key) out.push({ key: decodeXml(key), size: Number(size ?? 0) });
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1] ?? null) : null;
    if (!token) break;
    token = decodeXml(token);
  }
  return out;
}
const decodeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export async function copyObject(from: string, to: string) {
  const r = await send(objectUrl(to), {
    method: "PUT",
    headers: { "x-amz-copy-source": `/${encodeURIComponent(BUCKET_NAME)}/${from.split("/").map(encodeURIComponent).join("/")}` },
  });
  if (!r.ok) throw new Error(`Cloudflare copy failed (${r.status})`);
}

/**
 * Set up AND actually working right now. Until Cloudflare answers properly (e.g. a new account
 * whose address isn't ready yet), the app keeps using Supabase, so nothing breaks.
 * Checked at most every 5 minutes per server.
 */
let health: { ok: boolean; at: number } | null = null;
export async function r2Ready(): Promise<boolean> {
  if (!r2Configured()) return false;
  if (health && Date.now() - health.at < (health.ok ? 600_000 : 300_000)) return health.ok;
  health = { ok: (await r2Check()) === null, at: Date.now() };
  return health.ok;
}

/** Is Cloudflare reachable with these keys? (For the setup check in Me.) */
export async function r2Check(): Promise<string | null> {
  try {
    const r = await send(`${ENDPOINT}/${encodeURIComponent(BUCKET_NAME)}?list-type=2&max-keys=1`);
    if (r.ok) return null;
    const t = await r.text();
    if (r.status === 403) return "Cloudflare refused the keys. Check R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, and that the token can edit this bucket.";
    if (r.status === 404 || /NoSuchBucket/.test(t)) return "Cloudflare can't find the bucket. Check R2_BUCKET (and R2_ACCOUNT_ID).";
    return `Cloudflare answered ${r.status}.`;
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    const why = err.cause?.code ?? err.cause?.message ?? err.message;
    const host = (() => { try { return new URL(ENDPOINT).host; } catch { return ENDPOINT; } })();
    if (!/^[0-9a-f]{32}$/.test(ACCOUNT)) {
      return `R2_ACCOUNT_ID should be the 32-character Account ID (letters a–f and numbers). What's in Vercel looks different (${RAW_ACCOUNT.length} characters). Tried ${host}.`;
    }
    return `Couldn't reach Cloudflare at ${host} (${why}). Check that R2_ACCOUNT_ID is the Account ID from the R2 page.`;
  }
}
