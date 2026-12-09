"use client";

export type AiItem = {
  name: string;
  category: string;
  color: string;
  description: string;
  box_2d: number[];
  fully_visible: boolean;
  seasons?: string[];
  brand?: string | null;
  brand_evidence?: string | null;
  size?: string | null;
  material?: string | null;
  pattern?: string | null;
  formality?: string | null;
  tags?: string[];
  backdrop?: string;
  facing?: string | null;
  fit?: string;
};

export type LabelInfo = { brand?: string | null; size?: string | null; material?: string | null; care?: string | null; made_in?: string | null };

export type AiStatus = { enabled: boolean; spent?: number; limit?: number };

export class AiError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}

const CACHE_KEY = "hangtag.ai.status";

/** Last known AI status on this device (instant, may be slightly out of date), or null on first visit. */
export function cachedAiStatus(): AiStatus | null {
  try {
    const v = localStorage.getItem(CACHE_KEY);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
}

export async function aiStatus(): Promise<AiStatus> {
  try {
    const r = await fetch("/api/ai", { cache: "no-store" });
    const s: AiStatus = await r.json();
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(s)); } catch {}
    return s;
  } catch {
    return cachedAiStatus() ?? { enabled: false };
  }
}

async function post(path: string, token: string, form: FormData) {
  const r = await fetch(path, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new AiError(j.error ?? `AI request failed (${r.status})`, j.code);
  }
  return r;
}

export async function aiAnalyze(photo: Blob, mode: string, token: string): Promise<AiItem[]> {
  const form = new FormData();
  form.append("image", photo, "photo.jpg");
  form.append("mode", mode);
  const r = await post("/api/ai/analyze", token, form);
  return (await r.json()).items ?? [];
}

// The signed-in person's body shape (Me → Studio photos), used when an item is unisex.
let defaultBody = "";
export const setDefaultBody = (b?: string | null) => { defaultBody = b ?? ""; };
// …and their build from Me → Your measurements (e.g. "a tall man with broad shoulders"), if added.
let defaultBuild = "";
export const setDefaultBuild = (b?: string | null) => { defaultBuild = b ?? ""; };

export async function aiRedraw(photo: Blob, item: Pick<AiItem, "description" | "color"> & { box_2d?: number[] | null; category?: string; backdrop?: string; side?: "front" | "back"; fit?: string; build?: string }, token: string): Promise<Blob> {
  const form = new FormData();
  form.append("category", item.category ?? "");
  form.append("backdrop", item.backdrop ?? "");
  form.append("side", item.side ?? "front");
  const fit = item.fit === "women" || item.fit === "men" ? item.fit : defaultBody;
  form.append("fit", fit);
  // the person's own build, unless the piece is clearly cut for someone else (a man's shirt bought for a partner)
  const build = item.build ?? (fit && defaultBody && fit !== defaultBody ? "" : defaultBuild);
  form.append("build", build);
  form.append("image", photo, "photo.jpg");
  form.append("description", item.description);
  form.append("color", item.color ?? "");
  form.append("box", JSON.stringify(item.box_2d ?? null));
  const r = await post("/api/ai/redraw", token, form);
  return r.blob();
}

/** Read a clothing label photo (brand, size, material, care). Less than a cent. */
export async function aiReadLabel(photo: Blob, token: string): Promise<LabelInfo> {
  const form = new FormData();
  form.append("image", photo, "label.jpg");
  const r = await post("/api/ai/label", token, form);
  return r.json();
}

export type TodayOutfit = { title: string; why: string; item_ids: string[] };

/** Outfit ideas for today from the person's own closet (about 0.04 AED). */
export async function aiToday(input: { items: unknown[]; weather: string; occasion: string; note?: string; today: string; body?: string; avoid?: string[][] }, token: string): Promise<TodayOutfit[]> {
  const r = await fetch("/api/ai/today", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new AiError(j.error ?? `AI request failed (${r.status})`, j.code);
  return j.outfits ?? [];
}
