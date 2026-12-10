import "server-only";
import { AwsClient } from "aws4fetch";

// Cloudflare R2 (S3-compatible) for photos: 10 GB free, downloads free.
// Set in Vercel: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.
// Until they're set, photos stay in Supabase Storage and everything works as before.

const ACCOUNT = (process.env.R2_ACCOUNT_ID ?? "").trim();
const KEY_ID = (process.env.R2_ACCESS_KEY_ID ?? "").trim();
const SECRET = (process.env.R2_SECRET_ACCESS_KEY ?? "").trim();
const BUCKET_NAME = (process.env.R2_BUCKET ?? "").trim();
// Optional: a different address, e.g. https://<account>.eu.r2.cloudflarestorage.com for an EU bucket
const ENDPOINT = ((process.env.R2_ENDPOINT ?? "").trim() || `https://${ACCOUNT}.r2.cloudflarestorage.com`).replace(/\/+$/, "");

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

export async function putObject(path: string, body: Blob | ArrayBuffer, type: string) {
  const r = await aws().fetch(objectUrl(path), { method: "PUT", body, headers: { "content-type": type } });
  if (!r.ok) throw new Error(`Cloudflare upload failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
}

export async function getObject(path: string): Promise<Blob | null> {
  const r = await aws().fetch(objectUrl(path));
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Cloudflare download failed (${r.status})`);
  return new Blob([await r.arrayBuffer()], { type: r.headers.get("content-type") ?? "application/octet-stream" });
}

export async function deleteObject(path: string) {
  const r = await aws().fetch(objectUrl(path), { method: "DELETE" });
  if (!r.ok && r.status !== 404) throw new Error(`Cloudflare delete failed (${r.status})`);
}

export async function copyObject(from: string, to: string) {
  const r = await aws().fetch(objectUrl(to), {
    method: "PUT",
    headers: { "x-amz-copy-source": `/${encodeURIComponent(BUCKET_NAME)}/${from.split("/").map(encodeURIComponent).join("/")}` },
  });
  if (!r.ok) throw new Error(`Cloudflare copy failed (${r.status})`);
}

/** Is Cloudflare reachable with these keys? (For the setup check in Me.) */
export async function r2Check(): Promise<string | null> {
  try {
    const r = await aws().fetch(`${ENDPOINT}/${encodeURIComponent(BUCKET_NAME)}?list-type=2&max-keys=1`);
    if (r.ok) return null;
    const t = await r.text();
    if (r.status === 403) return "Cloudflare refused the keys. Check R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY, and that the token can edit this bucket.";
    if (r.status === 404 || /NoSuchBucket/.test(t)) return "Cloudflare can't find the bucket. Check R2_BUCKET (and R2_ACCOUNT_ID).";
    return `Cloudflare answered ${r.status}.`;
  } catch (e) {
    return `Couldn't reach Cloudflare: ${(e as Error).message}. Check R2_ACCOUNT_ID.`;
  }
}
