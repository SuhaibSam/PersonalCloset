import { removePhotos, uploadPhoto } from "./photos";
import { shrinkPhoto } from "./selfies";
import { supabase } from "./supabase";
import type { HijabStyle } from "./hijabSuggest";

// Saving your hijab styles and linking them to outfits. Photos go in your own folder under styles/.

export async function myStyles(): Promise<HijabStyle[]> {
  const { data, error } = await supabase().from("hijab_styles").select("*").order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as HijabStyle[];
}

export async function saveStyle(uid: string, s: Omit<HijabStyle, "id" | "photo_path"> & { id?: string; photo_path: string | null }, photo: Blob | null) {
  let photo_path = s.photo_path;
  const old = s.photo_path;
  if (photo) {
    const blob = await shrinkPhoto(photo, 1400);
    photo_path = `${uid}/styles/${crypto.randomUUID()}.jpg`;
    const { error } = await uploadPhoto(photo_path, blob);
    if (error) throw new Error(`The photo didn't save: ${error.message}`);
  }
  const row = {
    name: s.name.trim().slice(0, 60) || "My style", steps: s.steps.trim().slice(0, 1500), photo_path,
    good_for: s.good_for, fabrics: s.fabrics.slice(0, 8), pins: s.pins,
  };
  const db = supabase();
  const res = s.id
    ? await db.from("hijab_styles").update(row).eq("id", s.id).select("*").single()
    : await db.from("hijab_styles").insert(row).select("*").single();
  if (res.error) { if (photo) await removePhotos([photo_path!]); throw new Error(res.error.message); }
  if (photo && old) await removePhotos([old]);
  return res.data as HijabStyle;
}

export async function deleteStyle(s: Pick<HijabStyle, "id" | "photo_path">) {
  const { error } = await supabase().from("hijab_styles").delete().eq("id", s.id);
  if (error) throw new Error(error.message);
  if (s.photo_path) await removePhotos([s.photo_path]);
}

/** outfit id → style id, for your outfits. */
export async function outfitStyles(): Promise<Map<string, string>> {
  const { data } = await supabase().from("outfit_styles").select("outfit_id, style_id");
  return new Map((data ?? []).map((r) => [r.outfit_id as string, r.style_id as string]));
}

export async function setOutfitStyle(outfitId: string, styleId: string | null) {
  const db = supabase();
  const { error } = styleId
    ? await db.from("outfit_styles").upsert({ outfit_id: outfitId, style_id: styleId }, { onConflict: "outfit_id" })
    : await db.from("outfit_styles").delete().eq("outfit_id", outfitId);
  if (error) throw new Error(error.message);
}
