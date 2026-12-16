"use client";

import { isNativeApp, shareFileNative } from "./native";
import { fetchPhoto } from "./photos";

// Turn an outfit "look" (the SVG on screen) into a picture to share on WhatsApp, Instagram…

const blobToDataUrl = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result));
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function fitText(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

/** A 1080×1350 PNG (Instagram portrait size) of the look, with its title and the HangTag name. */
export async function outfitPicture(svg: SVGSVGElement, title: string, subtitle = ""): Promise<Blob> {
  const W = 1080, H = 1350;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // pictures must be inside the SVG itself to be drawn on a canvas
  await Promise.all([...clone.querySelectorAll("image")].map(async (im) => {
    const href = im.getAttribute("href");
    if (!href || href.startsWith("data:")) return;
    const b = await (await fetchPhoto(href)).blob();
    im.setAttribute("href", await blobToDataUrl(b));
  }));
  const vb = svg.viewBox.baseVal;
  const box = { x: 70, y: 70, w: W - 140, h: H - 330 };
  const scale = Math.min(box.w / vb.width, box.h / vb.height);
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
  ctx.fillStyle = "#eceef1"; ctx.fillRect(0, 0, W, H);
  // white "stage"
  const g = ctx.createRadialGradient(W / 2, H * 0.36, 50, W / 2, H * 0.36, H * 0.75);
  g.addColorStop(0, "#ffffff"); g.addColorStop(0.6, "#ffffff"); g.addColorStop(1, "#f1f2f5");
  ctx.fillStyle = g; roundRect(ctx, 40, 40, W - 80, H - 250, 44); ctx.fill();
  ctx.drawImage(img, (W - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);

  await document.fonts?.ready;
  ctx.fillStyle = "#1b2130";
  ctx.font = "800 58px 'Bricolage Grotesque', system-ui, sans-serif";
  ctx.fillText(fitText(ctx, title || "My outfit", W - 120), 60, H - 130);
  if (subtitle) {
    ctx.fillStyle = "#646b80";
    ctx.font = "500 34px 'Instrument Sans', system-ui, sans-serif";
    ctx.fillText(fitText(ctx, subtitle, W - 380), 60, H - 75);
  }
  // HangTag mark, bottom right
  ctx.font = "800 38px 'Bricolage Grotesque', system-ui, sans-serif";
  const label = "HangTag", lw = ctx.measureText(label).width;
  ctx.fillStyle = "#1b2130"; ctx.fillText(label, W - 60 - lw, H - 75);
  const tx = W - 60 - lw - 52, ty = H - 104;
  ctx.beginPath(); ctx.moveTo(tx, ty + 16); ctx.lineTo(tx + 14, ty); ctx.lineTo(tx + 40, ty); ctx.lineTo(tx + 40, ty + 32); ctx.lineTo(tx + 14, ty + 32); ctx.closePath();
  ctx.fillStyle = "#ead9b2"; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = "#b99c5e"; ctx.stroke();
  ctx.beginPath(); ctx.arc(tx + 15, ty + 16, 4, 0, Math.PI * 2); ctx.fillStyle = "#b99c5e"; ctx.fill();

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't make the picture."))), "image/png"));
}

/** Open the phone's share sheet with the picture, or download it where sharing files isn't supported. */
export async function sharePicture(blob: Blob, name: string) {
  if (isNativeApp()) return shareFileNative(blob, `${name}.png`, name); // Android app: its share sheet
  const file = new File([blob], `${name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "outfit"}.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); } catch { /* closed the share sheet */ }
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
