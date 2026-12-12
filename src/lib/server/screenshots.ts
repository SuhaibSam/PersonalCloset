import "server-only";
import { BUCKET } from "@/lib/constants";
import { admin } from "./ai";
import { deleteObject, putObject, r2Configured, signedGet } from "./r2";

// Screenshots attached to feedback: in Cloudflare when it's set up ("r2:" paths), otherwise in
// Supabase Storage ("sb:"). Only the server reads them, for the owner's dashboard.

export async function saveScreenshot(userId: string, id: number, file: Blob): Promise<string> {
  const path = `feedback/${userId}/${id}.jpg`;
  if (r2Configured()) { await putObject(path, file, "image/jpeg"); return `r2:${path}`; }
  const { error } = await admin().storage.from(BUCKET).upload(path, file, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(error.message);
  return `sb:${path}`;
}

export async function screenshotUrl(stored: string, seconds = 3600): Promise<string | null> {
  const [where, path] = [stored.slice(0, 3), stored.slice(3)];
  if (where === "r2:") return r2Configured() ? signedGet(path, seconds) : null;
  const { data } = await admin().storage.from(BUCKET).createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}

export async function deleteScreenshot(stored: string) {
  const [where, path] = [stored.slice(0, 3), stored.slice(3)];
  if (where === "r2:") { if (r2Configured()) await deleteObject(path); return; }
  await admin().storage.from(BUCKET).remove([path]);
}
