"use client";

import { BUCKET } from "./constants";
import { reportProblem } from "./errorReports";
import { supabase } from "./supabase";

// Every photo save, open, copy and delete in the app goes through here.
// Photos live in Cloudflare R2 once it's set up (10 GB free, free downloads), handed out by our
// server after it checks who may see them; until then (and for photos not moved yet) in
// Supabase Storage, exactly as before.

const DAY = 86_400;

let mode: boolean | null = null;
let modeP: Promise<boolean> | null = null;
/** Is Cloudflare set up on the server? Only a real answer is remembered: if the server can't be
 *  reached (no signal, a server hiccup), it asks again next time, and meanwhile assumes Cloudflare,
 *  so a photo is never quietly saved to Supabase. (Before, one failed check at app start sent
 *  every photo of that visit to Supabase.) */
function onCloudflare(): Promise<boolean> {
  if (mode !== null) return Promise.resolve(mode);
  return (modeP ??= fetch("/api/photos", { cache: "no-store" })
    .then(async (r) => {
      const j = r.ok ? await r.json().catch(() => null) : null;
      if (j && typeof j.r2 === "boolean") mode = j.r2;
      return j && typeof j.r2 === "boolean" ? j.r2 : true;
    })
    .catch(() => true)
    .finally(() => { modeP = null; }));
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
      try {
        const { data } = await supabase().storage.from(BUCKET).createSignedUrls(missing.slice(i, i + 100), DAY);
        for (const r of data ?? []) if (r.path && r.signedUrl) add(r.path, r.signedUrl, DAY);
      } catch (e) { console.warn("Photo links", e); }
    }
  }
  // offline (or the links couldn't be fetched): the last link still finds the photo kept on this
  // device (the service worker looks photos up by their path, whatever the link), and a photo
  // with no link at all is asked for by its path
  for (const p of missing) {
    if (out[p]) continue;
    const old = mem.get(p);
    if (old) out[p] = old.url;
    else if (typeof navigator !== "undefined" && navigator.onLine === false) out[p] = `${location.origin}/offline-photo/${encodeURIComponent(p)}`;
  }
  persist();
  return out;
}

/** Forget a link (the photo was replaced or deleted). */
export function forgetUrl(path: string) {
  mem.delete(path);
  persist();
}

/**
 * Download a photo so the app can read it (measure it, send it to the AI, put it in a zip…).
 * Always fresh from the network: Cloudflare only adds the "this site may read it" permission
 * when a download asks for it, and a copy the browser cached for an ordinary picture (a
 * thumbnail) doesn't have it, so reusing that copy is blocked. Supabase always added it, which
 * is why this only showed once every photo was in Cloudflare.
 */
export function fetchPhoto(url: string) {
  return fetch(url, { cache: "no-store" });
}

/** Forget every saved link (after photos were moved, so old links point to the old place). */
export function forgetAllUrls() {
  mem.clear();
  persist();
  if (typeof window !== "undefined") window.dispatchEvent(new Event(STALE));
}

// A saved link can stop working before it expires: when a photo was moved to Cloudflare and its
// Supabase copy deleted, a link made before the move points to the deleted copy. When a picture
// fails to load, forget its link and tell the pages to ask for a fresh one (once per photo every
// few minutes, so a photo that really is missing doesn't loop).
export const STALE = "hangtag:photo-links-stale";
const retried = new Map<string, number>();

/**
 * This photo's link didn't work (a picture failed to load, or a download for measuring it did):
 * forget it and ask the pages for a fresh one. Once per photo every few minutes.
 * Returns false if it was already retried just now (so the caller can stop waiting for it).
 */
export function photoLinkFailed(path: string): boolean {
  if (Date.now() - (retried.get(path) ?? 0) < 300_000) {
    // a fresh link didn't help either: worth the owner knowing
    if (typeof navigator === "undefined" || navigator.onLine !== false) reportProblem("photo", "A photo didn't load, even with a fresh link", path);
    return false;
  }
  retried.set(path, Date.now());
  forgetUrl(path);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(STALE, { detail: path }));
  return true;
}

if (typeof window !== "undefined") {
  document.addEventListener("error", (e) => {
    const el = e.target as Element | null;
    if (!el || !(el instanceof HTMLImageElement || el instanceof SVGImageElement)) return;
    const src = el instanceof HTMLImageElement ? el.currentSrc || el.src : el.getAttribute("href") ?? "";
    if (!src) return;
    for (const [p, hit] of mem) {
      if (hit.url === src) { photoLinkFailed(p); return; }
    }
  }, true);
}

// ── Saving, copying, deleting ────────────────────────────────────────────────────

/** Save a photo at `path` (in your own folder). */
export async function uploadPhoto(path: string, blob: Blob): Promise<{ error: Error | null }> {
  const type = blob.type || "image/jpeg";
  try {
    if (await onCloudflare()) {
      const { url } = await api({ action: "upload", path, type, size: blob.size });
      const r = await fetch(url, { method: "PUT", body: blob, headers: { "content-type": type } });
      if (!r.ok) {
        // Cloudflare refused it: the person sees an error to try again, and the owner hears about it
        reportProblem("error", `A photo upload to Cloudflare failed (${r.status})`, path);
        throw new Error(`Upload failed (${r.status})`);
      }
      return { error: null };
    }
    const { error } = await supabase().storage.from(BUCKET).upload(path, blob, { contentType: type });
    return { error: error ? new Error(error.message) : null };
  } catch (e) {
    // couldn't get an upload link (e.g. "Cloudflare isn't working right now"): worth knowing about too
    const m = (e as Error).message ?? "";
    if (!/^Upload failed|fetch|network|load failed/i.test(m) && (typeof navigator === "undefined" || navigator.onLine !== false)) reportProblem("error", `A photo couldn't be saved: ${m}`.slice(0, 300), path);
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
  for (let attempt = 0; attempt < 2; attempt++) {
    const url = (await photoUrls([path]))[path];
    if (!url) return null;
    const r = await fetchPhoto(url).catch(() => null);
    if (r?.ok) return r.blob();
    forgetUrl(path); // an old link: try once more with a fresh one
  }
  return null;
}
