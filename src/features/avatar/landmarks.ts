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
  const { data: { session } } = await supabase().auth.getSession();
  if (!session) return null;

  const form = new FormData();
  const saved = !path.startsWith("try:") && !item.id.startsWith("try-");
  // (a saved hijab may already have points on the server, free, so ask even when AI is off;
  // a try-on piece always needs the AI)
  if (!saved && !(await aiStatus()).enabled) return null;
  if (saved) {
    // a hijab in a closet (yours or a friend's): the server finds the points once and keeps them
    // with the item, so nobody pays for them twice
    form.append("item_id", item.id);
    form.append("path", path);
  } else {
    // a piece you're only trying on: nothing to save it to
    form.append("image", await (await fetch(url)).blob(), "hijab.png");
    form.append("path", path);
  }
  const r = await fetch("/api/ai/landmarks", { method: "POST", headers: { authorization: `Bearer ${session.access_token}` }, body: form });
  if (!r.ok) return null;
  const { fit } = (await r.json()) as { fit?: HijabFit | null };
  return fit && Array.isArray(fit.ls) && Array.isArray(fit.rs) ? { ...fit, path } : null;
}
