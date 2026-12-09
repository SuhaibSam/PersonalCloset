"use client";

import { aiRedraw, AiError } from "./ai";
import { BUCKET, categoryLabel } from "./constants";
import { forgetUrl, supabase } from "./supabase";
import { bodyOf, type Item, type Profile } from "./types";

/** What we tell the AI the item is (its saved AI description, or details from the item). */
export function describeItem(item: Item) {
  return item.ai_description
    || [item.name, item.color && `main colour ${item.color}`, categoryLabel(item.category).toLowerCase(), item.material, item.pattern, item.notes]
      .filter(Boolean).join(", ");
}

/** Make a new AI studio photo of an existing item (from its original photo if kept). Returns the new cut-out. */
export async function makeStudioCutout(item: Item, token: string): Promise<Blob> {
  const { onWhite, cutoutFromStudio } = await import("./vision/process");
  const store = supabase().storage.from(BUCKET);
  let photo: Blob | null = null;
  if (item.original_path) photo = (await store.download(item.original_path)).data;
  if (!photo) {
    const { data } = await store.download(item.image_path);
    if (!data) throw new Error("Couldn't load the photo.");
    photo = await onWhite(data);
  }
  // Shape the studio photo on the owner's body (Me → Studio photos), so a partner's
  // clothes use their shape, not yours.
  const { data: owner } = await supabase().from("profiles").select("avatar").eq("id", item.owner_id).maybeSingle();
  const body = bodyOf(owner?.avatar as Profile["avatar"]);
  const { data: shape } = await supabase().rpc("body_shape", { uid: item.owner_id });
  const build = (shape as { build?: string } | null)?.build ?? "";
  const img = await aiRedraw(photo, { description: describeItem(item), color: item.color ?? "", box_2d: null, category: item.category, fit: body, build }, token);
  return cutoutFromStudio(img);
}

/** Save a studio cut-out as the item's picture (keeps the clean cut-out to switch back to). */
export async function saveStudioCutout(item: Item, cutout: Blob): Promise<Item> {
  const db = supabase();
  const store = db.storage.from(BUCKET);
  const ext = cutout.type === "image/webp" ? "webp" : "png";
  const path = `${item.owner_id}/items/${item.id}-studio-${Date.now()}.${ext}`;
  const up = await store.upload(path, cutout, { contentType: cutout.type });
  if (up.error) throw up.error;
  const { error } = await db.from("items").update({ studio_path: path, use_studio: true }).eq("id", item.id);
  if (error) throw error;
  if (item.studio_path) { await store.remove([item.studio_path]); forgetUrl(item.studio_path); }
  return { ...item, studio_path: path, use_studio: true };
}

/** Redraw and save in one go (used for redrawing many items at once). */
export async function redrawItem(item: Item, token: string): Promise<Item> {
  return saveStudioCutout(item, await makeStudioCutout(item, token));
}

export const isBudgetError = (e: unknown) => e instanceof AiError && e.code === "budget";
