"use client";

import { HangTag, isNativeApp } from "./native";
import { supabase } from "./supabase";
import { downloadPhoto } from "./photos";
import { localDay } from "./wear";
import { displayPath, type Item, type Outfit } from "./types";

// The Android home-screen widget (app 2.3+): today's and tomorrow's planned outfits.
// Sent to the app when HangTag opens, comes back to the front, or outfits change. The widget
// picks today's by itself, so it stays right after midnight until the app next opens.

let last = 0;
let running: Promise<void> | null = null;

const toBase64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] ?? "");
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

const loadImage = (blob: Blob) => new Promise<HTMLImageElement>((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => rej(new Error("bad image"));
  img.src = URL.createObjectURL(blob);
});

/** The outfit's board (pieces where they were placed), on white, 480×640. */
async function boardPicture(o: Outfit, items: Record<string, Item>): Promise<string> {
  const W = 480, H = 640;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  const pieces = [...o.layout].filter((l) => items[l.item_id]).sort((a, b) => a.z - b.z);
  const pics = await Promise.all(pieces.map(async (l) => {
    const blob = await downloadPhoto(displayPath(items[l.item_id])).catch(() => null);
    return blob ? loadImage(blob).catch(() => null) : null;
  }));
  pieces.forEach((l, i) => {
    const img = pics[i];
    if (!img) return;
    const w = (l.w / 100) * W, h = w * (img.height / img.width);
    ctx.drawImage(img, (l.x / 100) * W - w / 2, (l.y / 100) * H - h / 2, w, h);
    URL.revokeObjectURL(img.src);
  });
  return toBase64(await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("no picture"))), "image/png")));
}

/** Send today's and tomorrow's outfits to the widget (no-op on the website or older app versions). */
export function updateWidget(force = false): Promise<void> {
  if (!isNativeApp()) return Promise.resolve();
  if (!force && Date.now() - last < 30_000) return running ?? Promise.resolve();
  last = Date.now();
  running = (async () => {
    try {
      const db = supabase();
      const { data: { session } } = await db.auth.getSession();
      if (!session) { await HangTag.setWidget({ days: [], signedIn: false }); return; }
      const now = new Date();
      const today = localDay(now);
      const tomorrow = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
      const { data } = await db.from("outfits").select("*").eq("owner_id", session.user.id)
        .in("planned_for", [today, tomorrow]).in("status", ["saved", "accepted"]).order("updated_at", { ascending: false });
      const list = (data ?? []) as Outfit[];
      const chosen = [today, tomorrow].map((d) => list.find((o) => o.planned_for === d)).filter(Boolean) as Outfit[];
      const ids = [...new Set(chosen.flatMap((o) => o.layout.map((l) => l.item_id)))];
      const { data: its } = ids.length ? await db.from("items").select("*").in("id", ids) : { data: [] };
      const items = Object.fromEntries(((its ?? []) as Item[]).map((i) => [i.id, i]));
      const days = await Promise.all(chosen.map(async (o) => ({
        date: o.planned_for!,
        title: o.title,
        subtitle: [o.event || o.occasion, (o.people ?? []).length ? `with ${(o.people ?? []).join(", ")}` : ""].filter(Boolean).join(", "),
        image: await boardPicture(o, items).catch(() => ""),
      })));
      await HangTag.setWidget({ days, signedIn: true });
    } catch { /* an older app without the widget, or offline: nothing to do */ }
    finally { running = null; }
  })();
  return running;
}
