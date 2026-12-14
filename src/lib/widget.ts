"use client";

import { HangTag, isNativeApp } from "./native";
import { supabase } from "./supabase";
import { downloadPhoto, fetchPhoto } from "./photos";
import { localDay } from "./wear";
import { displayPath, type Item, type Outfit } from "./types";
import { signedUrls } from "./supabase";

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

/** The outfit's board (pieces where they were placed), on white, 480×640. Used if the look can't be drawn. */
async function boardPicture(o: Outfit, items: Record<string, Item>): Promise<Blob> {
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
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("no picture"))), "image/png"));
}

const toDataUrl = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result));
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

/**
 * The outfit on the mannequin, exactly like its card on Outfits: the same view is drawn off-screen,
 * and once every piece is in place, turned into a 480×640 picture.
 */
async function lookPicture(o: Outfit, items: Record<string, Item>): Promise<Blob> {
  const [{ createRoot }, { createElement }, { AvatarView, AVATAR_ENABLED }] = await Promise.all([
    import("react-dom/client"), import("react"), import("@/features/avatar"),
  ]);
  if (!AVATAR_ENABLED) throw new Error("no look");
  const pieces = o.layout.map((l) => items[l.item_id]).filter(Boolean);
  const urls = await signedUrls(pieces.map(displayPath));
  const host = document.createElement("div");
  host.className = "stage";
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:480px;height:640px;display:grid;place-items:center;pointer-events:none";
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    root.render(createElement(AvatarView, { compact: true, className: "max-h-full w-full", items: pieces, urls, pathOf: displayPath, options: o.avatar ?? {}, wearer: o.owner_id }));
    // wait until the pieces stop changing (each is measured and placed), up to 10 s
    let last = -1, steady = 0;
    for (let t = 0; t < 100 && steady < 6; t++) {
      await new Promise((r) => setTimeout(r, 100));
      const n = host.querySelectorAll("svg image").length;
      steady = n > 0 && n === last ? steady + 1 : 0;
      last = n;
    }
    const svg = host.querySelector("svg");
    if (!svg || !last) throw new Error("no look");
    const clone = svg.cloneNode(true) as SVGSVGElement;
    await Promise.all([...clone.querySelectorAll("image")].map(async (im) => {
      const href = im.getAttribute("href");
      if (!href || href.startsWith("data:")) return;
      const b = await (await fetchPhoto(href)).blob();
      im.setAttribute("href", await toDataUrl(b));
    }));
    const vb = svg.viewBox.baseVal;
    const W = 480, H = 640, pad = 16;
    const scale = Math.min((W - pad * 2) / vb.width, (H - pad * 2) / vb.height);
    const dw = vb.width * scale, dh = vb.height * scale;
    clone.setAttribute("width", String(Math.round(dw)));
    clone.setAttribute("height", String(Math.round(dh)));
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    await img.decode();
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("no picture"))), "image/png"));
  } finally {
    root.unmount();
    host.remove();
  }
}

/** A 480×640 picture of an outfit: on the mannequin, like its card; the board if that can't be drawn.
 *  (Also used for "Help me choose" polls.) */
export const outfitImage = (o: Outfit, items: Record<string, Item>) => lookPicture(o, items).catch(() => boardPicture(o, items));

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
        // on the mannequin, like its card; the board if that can't be drawn
        image: await outfitImage(o, items).then(toBase64).catch(() => ""),
      })));
      await HangTag.setWidget({ days, signedIn: true });
    } catch { /* an older app without the widget, or offline: nothing to do */ }
    finally { running = null; }
  })();
  return running;
}
