"use client";

import { BUCKET } from "./constants";
import { supabase } from "./supabase";

// Every photo save, open, copy and delete in the app goes through here.
// Photos live in Cloudflare R2 once it's set up (10 GB free, free downloads), handed out by our
// server after it checks who may see them; until then (and for photos not moved yet) in
// Supabase Storage, exactly as before.

const DAY = 86_400;

let modeP: Promise<boolean> | null = null;
/** Is Cloudflare set up on the server? (Asked once per visit.) */
function onCloudflare(): Promise<boolean> {
  return (modeP ??= fetch("/api/photos", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { r2: false }))
    .then((j) => Boolean(j.r2))
    .catch(() => false));
}

async function token() {
  const { data: { session } } = await supabase().auth.getSession();
  return session;
}
async function api(body: unknown) {
  const s = await token();
  if (!s) throw new Error("Sign in first.");
  const r = await fetch("/api/photos", {
    method: "POST", headers: { authorization: `Bearer ${s.access_token}`, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Photo request failed (${r.status})`);
  return j;
}

// ── Links to open photos (kept on the phone for a day, so photos load from its memory) ──

type Hit = { url: string; until: number };
const mem = new Map<string, Hit>();
let storeKey = "";

async function cacheKey() {
  const s = await token();
  const key = `hangtag.photoUrls.${s?.user.id ?? "anon"}`;
  if (key === storeKey) return storeKey;
  mem.clear(); // someone else signed in: their own links only
  storeKey = key;
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey) ?? "{}") as Record<string, Hit>;
    const now = Date.now();
    for (const [p, h] of Object.entries(saved)) if (h.until > now) mem.set(p, h);
  } catch { /* storage unavailable */ }
  return storeKey;
}
function persist() {
  if (!storeKey) return;
  try {
    const now = Date.now();
    const keep = [...mem.entries()].filter(([, h]) => h.until > now).slice(-1500);
    localStorage.setItem(storeKey, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* full or unavailable: memory still works */ }
}

/** Links for these photos (only the ones you're allowed to see come back). */
export async function photoUrls(paths: (string | null | undefined)[]): Promise<Record<string, string>> {
  await cacheKey();
  const now = Date.now();
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const p of new Set(paths.filter(Boolean) as string[])) {
    const hit = mem.get(p);
    if (hit && hit.until > now) out[p] = hit.url;
    else missing.push(p);
  }
  if (!missing.length) return out;

  const add = (p: string, url: string, seconds: number) => {
    out[p] = url;
    mem.set(p, { url, until: now + Math.max(60, seconds - 3600) * 1000 });
  };
  if (await onCloudflare()) {
    for (let i = 0; i < missing.length; i += 300) {
      try {
        const { urls = {}, seconds = DAY } = await api({ action: "sign", paths: missing.slice(i, i + 300) });
        for (const [p, u] of Object.entries(urls as Record<string, string>)) add(p, u, seconds);
      } catch (e) { console.warn("Photo links", e); }
    }
  } else {
    for (let i = 0; i < missing.length; i += 100) {
      const { data } = await supabase().storage.from(BUCKET).createSignedUrls(missing.slice(i, i + 100), DAY);
      for (const r of data ?? []) if (r.path && r.signedUrl) add(r.path, r.signedUrl, DAY);
    }
  }
  persist();
  return out;
}

/** Forget a link (the photo was replaced or deleted). */
export function forgetUrl(path: string) {
  mem.delete(path);
  persist();
}

// ── Saving, copying, deleting ────────────────────────────────────────────────────

/** Save a photo at `path` (in your own folder). */
export async function uploadPhoto(path: string, blob: Blob): Promise<{ error: Error | null }> {
  const type = blob.type || "image/jpeg";
  try {
    if (await onCloudflare()) {
      const { url } = await api({ action: "upload", path, type, size: blob.size });
      const r = await fetch(url, { method: "PUT", body: blob, headers: { "content-type": type } });
      if (!r.ok) throw new Error(`Upload failed (${r.status})`);
      return { error: null };
    }
    const { error } = await supabase().storage.from(BUCKET).upload(path, blob, { contentType: type });
    return { error: error ? new Error(error.message) : null };
  } catch (e) {
    return { error: e as Error };
  }
}

/** Delete photos (your own). */
export async function removePhotos(paths: (string | null | undefined)[]) {
  const list = paths.filter(Boolean) as string[];
  if (!list.length) return;
  list.forEach((p) => mem.delete(p));
  persist();
  if (await onCloudflare()) {
    for (let i = 0; i < list.length; i += 50) await api({ action: "remove", paths: list.slice(i, i + 50) }).catch((e) => console.warn(e));
  } else {
    await supabase().storage.from(BUCKET).remove(list);
  }
}

/** Copy one of your photos to a new path. */
export async function copyPhoto(from: string, to: string): Promise<{ error: Error | null }> {
  try {
    if (await onCloudflare()) { await api({ action: "copy", from, to }); return { error: null }; }
    const { error } = await supabase().storage.from(BUCKET).copy(from, to);
    return { error: error ? new Error(error.message) : null };
  } catch (e) {
    return { error: e as Error };
  }
}

/** The photo itself (to redraw it, put it on a card, back it up…). */
export async function downloadPhoto(path: string | null | undefined): Promise<Blob | null> {
  if (!path) return null;
  const url = (await photoUrls([path]))[path];
  if (!url) return null;
  const r = await fetch(url).catch(() => null);
  return r?.ok ? r.blob() : null;
}
