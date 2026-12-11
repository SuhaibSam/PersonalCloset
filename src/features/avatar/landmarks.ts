"use client";

import { useEffect, useState } from "react";
import { aiStatus } from "@/lib/ai";
import { supabase } from "@/lib/supabase";
import type { HemFit, HijabFit, Item } from "@/lib/types";
import { slotOf } from "./rules";
import { fetchPhoto } from "@/lib/photos";

// Hijab and dupatta reference points: found once by AI for each picture and saved on the item,
// so their shoulders can be put exactly on the mannequin's shoulders.
// by picture (path + url); undefined = couldn't ask this time (tried again next time)
const found = new Map<string, Promise<HijabFit | HemFit | null | undefined>>();

/** Reference points for the hijabs and dupattas in `items` (by item id), as they become known. */
export function useHijabFits(items: Item[], urls: Record<string, string>, pathOf: (i: Item) => string) {
  // null = checked, and the picture isn't a worn one (e.g. a folded dupatta from before)
  const [fits, setFits] = useState<Record<string, HijabFit | null>>({});
  const hijabs = items.filter((i) => slotOf(i) === "hijab" || slotOf(i) === "dupatta");
  const key = hijabs.map((i) => `${i.id}:${pathOf(i)}:${urls[pathOf(i)] ? 1 : 0}:${i.fit?.path ?? ""}`).join(",");

  useEffect(() => {
    let alive = true;
    for (const it of hijabs) {
      const path = pathOf(it), url = urls[path];
      const kind = slotOf(it) === "dupatta" ? "dupatta" : "hijab";
      if (it.fit && it.fit.path === path && (it.fit.kind ?? "hijab") === kind) {
        const known = it.fit.none ? null : (it.fit as HijabFit);
        setFits((f) => (f[it.id] === known ? f : { ...f, [it.id]: known }));
        continue;
      }
      if (!url) continue;
      const k = `${kind}|${path}|${path.startsWith("try:") ? url : ""}`;
      if (!found.has(k)) found.set(k, find(it, path, url, kind).catch(() => { found.delete(k); return undefined; }));
      found.get(k)!.then((fit) => { if (alive && (fit || (fit === null && kind === "dupatta"))) setFits((f) => ({ ...f, [it.id]: fit as HijabFit | null })); });
    }
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return fits;
}

/**
 * For tops worn over trousers or a skirt: the front hem's line, if the top's back (or inside)
 * hangs lower than its front. Asked once per picture and saved on the item, like a hijab's points.
 * Only while the outfit has something on the legs (otherwise it makes no difference).
 */
export function useHemFits(items: Item[], urls: Record<string, string>, pathOf: (i: Item) => string) {
  const [fits, setFits] = useState<Record<string, HemFit | null>>({});
  const legs = items.some((i) => slotOf(i) === "bottoms" || slotOf(i) === "tights");
  const tops = legs ? items.filter((i) => slotOf(i) === "top" || slotOf(i) === "inner") : [];
  const key = tops.map((i) => `${i.id}:${pathOf(i)}:${urls[pathOf(i)] ? 1 : 0}:${i.fit?.path ?? ""}`).join(",");

  useEffect(() => {
    let alive = true;
    for (const it of tops) {
      const path = pathOf(it), url = urls[path];
      if (it.fit && it.fit.path === path && it.fit.kind === "hem" && (it.fit as HemFit).v === 2) {
        const known = it.fit.none ? null : (it.fit as HemFit);
        setFits((f) => (f[it.id] === known ? f : { ...f, [it.id]: known }));
        continue;
      }
      if (!url) continue;
      const k = `hem|${path}|${path.startsWith("try:") ? url : ""}`;
      if (!found.has(k)) found.set(k, find(it, path, url, "hem").catch(() => { found.delete(k); return undefined; }));
      found.get(k)!.then((fit) => { if (alive && fit !== undefined) setFits((f) => ({ ...f, [it.id]: (fit as HemFit | null) })); });
    }
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return fits;
}

async function find(item: Item, path: string, url: string, kind: "hijab" | "dupatta" | "hem"): Promise<HijabFit | HemFit | null> {
  const { data: { session } } = await supabase().auth.getSession();
  if (!session) throw new Error("signed out");

  const form = new FormData();
  form.append("kind", kind);
  const saved = !path.startsWith("try:") && !item.id.startsWith("try-");
  // (a saved hijab may already have points on the server, free, so ask even when AI is off;
  // a try-on piece always needs the AI)
  if (!saved && !(await aiStatus()).enabled) throw new Error("AI off");
  if (saved) {
    // a hijab in a closet (yours or a friend's): the server finds the points once and keeps them
    // with the item, so nobody pays for them twice
    form.append("item_id", item.id);
    form.append("path", path);
  } else {
    // a piece you're only trying on: nothing to save it to
    form.append("image", await (await fetchPhoto(url)).blob(), `${kind}.png`);
    form.append("path", path);
  }
  const r = await fetch("/api/ai/landmarks", { method: "POST", headers: { authorization: `Bearer ${session.access_token}` }, body: form });
  if (!r.ok) throw new Error(String(r.status));
  const { fit } = (await r.json()) as { fit?: Record<string, unknown> | null };
  if (kind === "hem") return fit && Array.isArray(fit.front) && fit.front.length >= 3 ? { path, kind: "hem", v: 2, front: fit.front as [number, number][] } : null;
  return fit && Array.isArray(fit.ls) && Array.isArray(fit.rs) ? ({ ...fit, path } as HijabFit) : null;
}
