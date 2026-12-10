"use client";

import { useEffect, useState } from "react";
import { aiStatus } from "@/lib/ai";
import { supabase } from "@/lib/supabase";
import type { HijabFit, Item } from "@/lib/types";
import { slotOf } from "./rules";

// Hijab reference points: found once by AI for each picture and saved on the item, so the
// hijab's shoulders can be put exactly on the mannequin's shoulders.
const found = new Map<string, Promise<HijabFit | null>>(); // by picture (path + url)

/** Reference points for the hijabs in `items` (by item id), as they become known. */
export function useHijabFits(items: Item[], urls: Record<string, string>, pathOf: (i: Item) => string) {
  const [fits, setFits] = useState<Record<string, HijabFit>>({});
  const hijabs = items.filter((i) => slotOf(i) === "hijab");
  const key = hijabs.map((i) => `${i.id}:${pathOf(i)}:${urls[pathOf(i)] ? 1 : 0}:${i.fit?.path ?? ""}`).join(",");

  useEffect(() => {
    let alive = true;
    for (const it of hijabs) {
      const path = pathOf(it), url = urls[path];
      if (it.fit && it.fit.path === path) { setFits((f) => (f[it.id] === it.fit ? f : { ...f, [it.id]: it.fit! })); continue; }
      if (!url) continue;
      const k = `${path}|${path.startsWith("try:") ? url : ""}`;
      if (!found.has(k)) found.set(k, find(it, path, url).catch(() => null));
      found.get(k)!.then((fit) => { if (alive && fit) setFits((f) => ({ ...f, [it.id]: fit })); });
    }
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return fits;
}

async function find(item: Item, path: string, url: string): Promise<HijabFit | null> {
  if (!(await aiStatus()).enabled) return null;
  const db = supabase();
  const { data: { session } } = await db.auth.getSession();
  if (!session) return null;

  const form = new FormData();
  form.append("image", await (await fetch(url)).blob(), "hijab.png");
  const r = await fetch("/api/ai/landmarks", { method: "POST", headers: { authorization: `Bearer ${session.access_token}` }, body: form });
  if (!r.ok) return null;
  const j = await r.json();
  const pt = (v: unknown): [number, number] | null =>
    Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && n >= 0 && n <= 1000) ? [v[1] / 1000, v[0] / 1000] : null; // [y,x] → [x,y]
  let ls = pt(j.left_shoulder), rs = pt(j.right_shoulder);
  if (!j.worn || !ls || !rs) return null;
  if (ls[0] > rs[0]) [ls, rs] = [rs, ls];
  const fit: HijabFit = { path, ls, rs, chin: pt(j.chin), crown: pt(j.crown) };

  // keep them with the item (only your own, real items: not a piece you're just trying on)
  if (item.owner_id === session.user.id && !path.startsWith("try:") && !item.id.startsWith("try-")) {
    await db.from("items").update({ fit }).eq("id", item.id);
  }
  return fit;
}
