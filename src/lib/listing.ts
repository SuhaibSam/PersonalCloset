"use client";

import { downloadPhoto } from "./photos";
import { displayPath, type Item } from "./types";

// Clear-out → Sell: a clean picture of a piece to post on a selling app or WhatsApp.

const loadImage = (blob: Blob) => new Promise<HTMLImageElement>((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => rej(new Error("Couldn't open the photo."));
  img.src = URL.createObjectURL(blob);
});

function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

/** A 1080×1350 picture: the piece on white, its name, and brand and size. */
export async function listingPicture(item: Item): Promise<Blob> {
  const photo = await downloadPhoto(displayPath(item));
  if (!photo) throw new Error("Couldn't load the photo.");
  const img = await loadImage(photo);
  const W = 1080, H = 1350;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  const box = { x: 80, y: 80, w: W - 160, h: H - 380 };
  const s = Math.min(box.w / img.width, box.h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.drawImage(img, (W - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);
  URL.revokeObjectURL(img.src);
  await document.fonts?.ready;
  ctx.fillStyle = "#1b2130";
  ctx.font = "800 60px 'Bricolage Grotesque', system-ui, sans-serif";
  ctx.fillText(fit(ctx, item.name || "For sale", W - 160), 80, H - 180);
  const details = [item.brand, item.size && `Size ${item.size}`, item.material].filter(Boolean).join("  ·  ");
  if (details) {
    ctx.fillStyle = "#646b80";
    ctx.font = "500 38px 'Instrument Sans', system-ui, sans-serif";
    ctx.fillText(fit(ctx, details, W - 160), 80, H - 110);
  }
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't make the picture."))), "image/png"));
}
