import "server-only";
import { BUCKET } from "@/lib/constants";
import { admin } from "./ai";
import { deleteObject, putObject, r2Configured, signedGet } from "./r2";

// Files only the server reads (feedback screenshots, poll pictures): in Cloudflare when it's set
// up ("r2:" paths), otherwise in Supabase Storage ("sb:"). The path always starts with the
// person's id (or feedback/<id>), so deleting an account removes them too.

export async function saveFile(path: string, file: Blob, type: string): Promise<string> {
  if (r2Configured()) { await putObject(path, file, type); return `r2:${path}`; }
  const { error } = await admin().storage.from(BUCKET).upload(path, file, { contentType: type, upsert: true });
  if (error) throw new Error(error.message);
  return `sb:${path}`;
}

export async function fileUrl(stored: string, seconds = 3600): Promise<string | null> {
  const [where, path] = [stored.slice(0, 3), stored.slice(3)];
  if (where === "r2:") return r2Configured() ? signedGet(path, seconds) : null;
  const { data } = await admin().storage.from(BUCKET).createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}

export async function deleteFile(stored: string) {
  const [where, path] = [stored.slice(0, 3), stored.slice(3)];
  if (where === "r2:") { if (r2Configured()) await deleteObject(path); return; }
  await admin().storage.from(BUCKET).remove([path]);
}

// feedback screenshots
export const saveScreenshot = (userId: string, id: number, file: Blob) => saveFile(`feedback/${userId}/${id}.jpg`, file, "image/jpeg");
export const screenshotUrl = fileUrl;
export const deleteScreenshot = deleteFile;
