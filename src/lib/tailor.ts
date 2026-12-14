"use client";

import { downloadPhoto } from "./photos";
import type { Profile } from "./types";
import { bodyOf } from "./types";

import { sharePicture } from "./shareOutfit";
import { supabase } from "./supabase";
import { tailorCard, type Design } from "./designs";

/** Make the tailor card (with or without a design) and open the share sheet. */
export async function shareTailorCard(profile: Profile, design?: Design) {
  const db = supabase();
  const { data: body } = await db.from("body_profiles").select("*").eq("user_id", profile.id).maybeSingle();
  const get = (p: string | null) => downloadPhoto(p);
  const card = await tailorCard({
    person: profile.display_name || `@${profile.username}`,
    kind: bodyOf(profile.avatar),
    measurements: body?.measurements ?? {},
    units: body?.units === "in" ? "in" : "cm",
    heightUnits: body?.height_units === "ftin" ? "ftin" : "cm",
    design: design ? {
      title: design.title, garment: design.garment, notes: design.notes, material: design.material, fabric: design.fabric,
      image: (await get(design.image_path))!, fabricPhoto: await get(design.fabric_path), detailPhoto: await get(design.detail_path),
    } : undefined,
  });
  await sharePicture(card, design ? `Tailor card - ${design.garment}` : "My measurements");
}
