"use client";

import { supabase } from "./supabase";
import { drapeKind } from "@/lib/drape";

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

export type WalletLot = { id: number; amount_usd: number; kind: "topup" | "correction"; created_at: string; left: number; expires_at: string };
export type SiteBudget = {
  mode?: "wallet" | "monthly"; spent: number; limit: number; reserved?: number;
  wallet?: { balance: number; added: number; used: number; expired: number; entries: WalletLot[] } | null;
  pool?: { spent: number; left: number };
  people?: Record<string, { available: number | null; carried: number }>;
};

export type AiStatus = {
  enabled: boolean; spent?: number; limit?: number;
  personal?: boolean; // the numbers are your own allowance (set by the site owner), not the site's budget
  left?: number; // what you can still use
  carried?: number; // your allowance saved up from earlier months (wallet)
  site?: SiteBudget; // the whole picture (site owner only)
  keyProblem?: string | null; // the server's Supabase key is wrong (site owner only)
};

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
    const { data: { session } } = await supabase().auth.getSession();
    if (!session) return cachedAiStatus() ?? { enabled: false };
    const r = await fetch("/api/ai", { cache: "no-store", headers: { authorization: `Bearer ${session.access_token}` } });
    const s: AiStatus = await r.json();
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(s)); } catch {}
    return s;
  } catch {
    return cachedAiStatus() ?? { enabled: false };
  }
}

/** Resolves when the page is on screen (phones pause the network for apps in the background). */
function onScreen(): Promise<void> {
  if (typeof document === "undefined" || document.visibilityState === "visible") return Promise.resolve();
  return new Promise((res) => {
    const on = () => { if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", on); res(); } };
    document.addEventListener("visibilitychange", on);
  });
}

async function post(path: string, token: string, form: FormData) {
  // A dropped connection ("Failed to fetch") usually means the phone switched apps, locked the
  // screen or lost signal mid-request: wait until we're back on screen and try again (twice).
  let r: Response | undefined;
  for (let attempt = 0; !r; attempt++) {
    try {
      r = await fetch(path, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
    } catch {
      if (attempt >= 2) throw new AiError("The connection dropped while the AI was working. Keep HangTag open (and the screen on) until it's done, then tap Redraw.", "network");
      await onScreen();
      await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
    }
  }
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

export async function aiRedraw(photo: Blob, item: Pick<AiItem, "description" | "color"> & { name?: string; box_2d?: number[] | null; category?: string; backdrop?: string; side?: "front" | "back"; fit?: string; build?: string }, token: string): Promise<Blob> {
  const form = new FormData();
  form.append("category", item.category ?? "");
  // hijab, dupatta or scarf, from the name (which the person can set with one tap): decides how it's drawn
  const kind = item.category === "accessory" ? drapeKind(item.name ?? "") : null;
  if (kind) form.append("kind", kind);
  form.append("backdrop", item.backdrop ?? "");
  form.append("side", item.side ?? "front");
  const fit = item.fit === "women" || item.fit === "men" ? item.fit : defaultBody;
  form.append("fit", fit);
  // the person's own build, unless the piece is clearly cut for someone else (a man's shirt bought for a partner)
  const build = item.build ?? (fit && defaultBody && fit !== defaultBody ? "" : defaultBuild);
  form.append("build", build);
  form.append("image", photo, "photo.jpg");
  // with its name too when the description doesn't say it ("dupatta" decides how it's drawn worn)
  const name = item.name?.trim();
  form.append("description", name && !item.description.toLowerCase().includes(name.toLowerCase()) ? `${name}: ${item.description}` : item.description);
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

export type FabricInfo = {
  name: string; colors: { name: string; hex: string }[]; pattern: string; embellishment: string; border?: string;
  texture: string; sheen: string; weight: string; drape: string; material: string; material_confidence?: string;
  material_reason?: string; suits: string[]; care?: string; backdrop: string;
};

/** Read a fabric: colours, pattern, embroidery, material… (less than a cent). */
export async function aiFabric(fabric: Blob, detail: Blob | null, token: string): Promise<FabricInfo> {
  const form = new FormData();
  form.append("fabric", fabric, "fabric.jpg");
  if (detail) form.append("detail", detail, "detail.jpg");
  const r = await post("/api/ai/fabric", token, form);
  return (await r.json()).fabric;
}

/** One line about the fabric, for the designer and the tailor. */
export const fabricText = (f: FabricInfo) => [
  `${f.name}.`, `Colours: ${f.colors.map((c) => c.name).join(", ")}.`, `Pattern: ${f.pattern}.`,
  f.embellishment && !/^none$/i.test(f.embellishment) ? `Embellishment: ${f.embellishment}.` : "",
  f.border && !/^none$/i.test(f.border) ? `Border: ${f.border}.` : "",
  `Texture: ${f.texture}, ${f.sheen}, ${f.weight} weight, ${f.drape} drape.`,
].filter(Boolean).join(" ");

/** Make a piece out of a fabric (about 0.15 AED). */
export async function aiDesign(fabric: Blob, detail: Blob | null, d: { garment: string; notes: string; fabric: FabricInfo; material: string; shape?: Blob | null }, token: string): Promise<Blob> {
  const form = new FormData();
  form.append("fabric", fabric, "fabric.jpg");
  if (detail) form.append("detail", detail, "detail.jpg");
  if (d.shape) form.append("shape", d.shape, "shape.jpg"); // a picture of the cut they want
  form.append("garment", d.garment);
  form.append("notes", d.notes);
  form.append("fabric_text", fabricText(d.fabric));
  form.append("material", d.material);
  form.append("backdrop", d.fabric.backdrop);
  form.append("fit", defaultBody);
  form.append("build", defaultBuild);
  const r = await post("/api/ai/design", token, form);
  return r.blob();
}
