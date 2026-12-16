import { removePhotos, uploadPhoto } from "./photos";
import { supabase } from "./supabase";

// Wear-it selfies: a private mirror photo of how you wore an outfit. Saved in your own photo folder
// under selfies/, listed in wear_selfies. Only you can see them (friends' photo links only cover clothes).

export type Selfie = { id: string; day: string; path: string; outfit_id: string | null; title: string; created_at: string };

/** A phone photo, made small enough to keep (longest side 1600px, JPEG). */
export async function shrinkPhoto(f: Blob, side = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("That photo couldn't be read."))), "image/jpeg", 0.85));
}

export async function saveSelfie(uid: string, photo: Blob, day: string, outfit: { id: string; title: string } | null) {
  if (!/^image\//.test(photo.type)) throw new Error("Pick a photo.");
  const blob = await shrinkPhoto(photo);
  const path = `${uid}/selfies/${day}-${crypto.randomUUID()}.jpg`;
  const { error: up } = await uploadPhoto(path, blob);
  if (up) throw new Error(`The photo didn't save: ${up.message}`);
  const { error } = await supabase().from("wear_selfies").insert({ day, path, outfit_id: outfit?.id ?? null, title: (outfit?.title ?? "").slice(0, 120) });
  if (error) { await removePhotos([path]); throw new Error(`The photo didn't save: ${error.message}`); }
}

export async function mySelfies(): Promise<Selfie[]> {
  const { data, error } = await supabase().from("wear_selfies").select("id, day, path, outfit_id, title, created_at").order("day", { ascending: false }).order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function deleteSelfie(s: Pick<Selfie, "id" | "path">) {
  const { error } = await supabase().from("wear_selfies").delete().eq("id", s.id);
  if (error) throw new Error(error.message);
  await removePhotos([s.path]);
}
