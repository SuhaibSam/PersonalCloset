"use client";

import { removePhotos } from "./photos";
import { supabase } from "./supabase";
import type { Item, Outfit } from "./types";

// Recently deleted: a deleted piece or outfit waits here for 30 days, then goes for good (with its
// photos). Everywhere else it's simply gone (the database hides it). supabase/bin_storage_selfies_speed.sql

export const BIN_DAYS = 30;
type Kind = "item" | "outfit";

/** Put pieces or outfits in the bin. Older databases (before the bin) delete them outright. */
export async function putInBin(kind: Kind, ids: string[]): Promise<{ error: string | null; binned: boolean }> {
  if (!ids.length) return { error: null, binned: true };
  const { error } = await supabase().rpc("bin_put", { kind, ids });
  if (!error) return { error: null, binned: true };
  if (!/bin_put/.test(error.message)) return { error: error.message, binned: true };
  const { error: gone } = await supabase().from(kind === "item" ? "items" : "outfits").delete().in("id", ids);
  return { error: gone?.message ?? null, binned: false };
}

export async function binContents(): Promise<{ items: Item[]; outfits: Outfit[] }> {
  const { data, error } = await supabase().rpc("bin_list");
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as { items?: Item[]; outfits?: Outfit[] };
  return { items: d.items ?? [], outfits: d.outfits ?? [] };
}

export async function restoreFromBin(kind: Kind, ids: string[]) {
  const { error } = await supabase().rpc("bin_restore", { kind, ids });
  if (error) throw new Error(error.message);
}

/** Delete for good, now, with the photos. */
export async function deleteForGood(kind: Kind, ids: string[]) {
  const { data, error } = await supabase().rpc("bin_purge", { kind, ids });
  if (error) throw new Error(error.message);
  await removePhotos((data ?? []) as string[]);
}

/** Days left before it goes for good. */
export const daysLeft = (deletedAt: string) => Math.max(0, BIN_DAYS - Math.floor((Date.now() - new Date(deletedAt).getTime()) / 86_400_000));
