"use client";

import type { FabricInfo } from "./ai";
import { feetInchesText, FIELDS, toUnit, type BodyKind, type HeightUnits, type Measurements } from "./body";

export type Design = {
  id: string; owner_id: string; title: string; garment: string; category: string; notes: string; material: string;
  fabric: FabricInfo; fabric_path: string | null; detail_path: string | null; image_path: string;
  status: "idea" | "tailor" | "made"; item_id: string | null; created_at: string;
};

export const MATERIALS = ["Cotton", "Linen", "Silk", "Chiffon", "Georgette", "Satin", "Crepe", "Velvet", "Wool", "Denim", "Polyester",
  "Jacquard", "Brocade", "Lace", "Organza", "Net", "Chanderi", "Rayon / viscose", "Knit / jersey", "Leather", "Other"];

/** What a fabric can become, with ideas for how to describe it. */
export const GARMENTS: { group: string; for: BodyKind | "any"; items: { name: string; hint: string }[] }[] = [
  { group: "Women's", for: "women", items: [
    { name: "Saree", hint: "e.g. sleeveless blouse with a deep back, pallu pleated" },
    { name: "Lehenga", hint: "e.g. heavy flare, short-sleeved choli, net dupatta" },
    { name: "Salwar kameez", hint: "e.g. knee-length kameez, straight pants, side slits" },
    { name: "Kurti", hint: "e.g. A-line, three-quarter sleeves, mandarin collar" },
    { name: "Abaya", hint: "e.g. open front, wide sleeves, embroidered cuffs" },
    { name: "Kaftan", hint: "e.g. floor length, V-neck, embroidered neckline" },
    { name: "Maxi dress", hint: "e.g. wrap style, flutter sleeves, belted waist" },
    { name: "Midi dress", hint: "e.g. square neck, puff sleeves, A-line skirt" },
    { name: "Blouse", hint: "e.g. bow neck, long balloon sleeves" },
    { name: "Crop top", hint: "e.g. sleeveless, square neck, fitted" },
    { name: "Skirt", hint: "e.g. high-waisted pleated midi" },
    { name: "Palazzo pants", hint: "e.g. high waist, wide flowing legs" },
    { name: "Jumpsuit", hint: "e.g. wide legs, belted, short sleeves" },
  ] },
  { group: "Men's", for: "men", items: [
    { name: "Kandura", hint: "e.g. Emirati style, no collar, tarboosh tassel" },
    { name: "Thobe", hint: "e.g. Saudi collar, two buttons, cufflinks" },
    { name: "Kurta", hint: "e.g. knee length, band collar, side slits" },
    { name: "Sherwani", hint: "e.g. knee length, high collar, fitted" },
    { name: "Waistcoat", hint: "e.g. five buttons, V-neck, two pockets" },
    { name: "Blazer", hint: "e.g. slim fit, notch lapel, two buttons" },
    { name: "Shorts", hint: "e.g. above the knee, drawstring" },
  ] },
  { group: "Anyone", for: "any", items: [
    { name: "Shirt", hint: "e.g. long sleeves, button-down collar, regular fit" },
    { name: "Short-sleeve shirt", hint: "e.g. camp collar, relaxed fit" },
    { name: "Trousers", hint: "e.g. straight leg, pleated front" },
    { name: "Jacket", hint: "e.g. cropped, zip front" },
    { name: "Dupatta / scarf", hint: "e.g. long rectangular, tasselled ends" },
  ] },
];

/** Closet category of a designed piece. */
export function categoryFor(garment: string) {
  const g = garment.toLowerCase();
  if (/saree|sari|lehenga|salwar|abaya|kaftan|kandura|thobe|dishdasha|jalabiya|dress|gown|jumpsuit|anarkali/.test(g)) return "dress";
  if (/blazer|jacket|coat|waistcoat|sherwani|cardigan|vest/.test(g)) return "outerwear";
  if (/trouser|pant|palazzo|skirt|short|jean/.test(g)) return "bottom";
  if (/dupatta|scarf|stole|shawl|hijab|shayla/.test(g)) return "accessory";
  return "top";
}

// ── Tailor card: one picture with everything a tailor needs ──────────────────

const blobToImg = async (b: Blob) => { const i = new Image(); i.src = URL.createObjectURL(b); await i.decode(); return i; };

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  const words = text.split(/\s+/);
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = w; } else line = t;
  }
  if (line) { ctx.fillText(line, x, y); y += lh; }
  return y;
}

function contain(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const s = Math.min(w / img.width, h / img.height);
  ctx.drawImage(img, x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s);
}
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height);
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, 24); ctx.clip();
  ctx.drawImage(img, x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s);
  ctx.restore();
}

export type TailorCardInput = {
  person: string;
  kind: BodyKind;
  measurements: Measurements;
  units: "cm" | "in";
  heightUnits?: HeightUnits;
  design?: { title: string; garment: string; notes: string; material: string; fabric: FabricInfo; image: Blob; fabricPhoto?: Blob | null; detailPhoto?: Blob | null };
};

/** A tall PNG to send to a tailor on WhatsApp. Works with or without a design. */
export async function tailorCard(t: TailorCardInput): Promise<Blob> {
  const W = 1080, P = 60;
  const c = document.createElement("canvas");
  c.width = W; c.height = t.design ? 2300 : 1150;
  const ctx = c.getContext("2d")!;
  await document.fonts?.ready;
  const display = "'Bricolage Grotesque', system-ui, sans-serif", body = "'Instrument Sans', system-ui, sans-serif";
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, c.height);

  let y = P + 40;
  ctx.fillStyle = "#1b2130"; ctx.font = `800 56px ${display}`;
  ctx.fillText(t.design ? "Tailoring order" : "My measurements", P, y);
  y += 46;
  ctx.fillStyle = "#646b80"; ctx.font = `500 30px ${body}`;
  ctx.fillText(`${t.person} · ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}`, P, y);
  y += 40;

  if (t.design) {
    const d = t.design;
    const pic = await blobToImg(d.image);
    // the design, big, with the fabric photo(s) beside it
    ctx.fillStyle = "#f3f4f7"; ctx.beginPath(); ctx.roundRect(P, y, 620, 760, 28); ctx.fill();
    contain(ctx, pic, P + 20, y + 20, 580, 720);
    const fx = P + 650, fw = W - P - fx;
    let fy = y;
    for (const [label, photo] of [["Fabric", d.fabricPhoto], ["Detail", d.detailPhoto]] as const) {
      if (!photo) continue;
      const im = await blobToImg(photo);
      cover(ctx, im, fx, fy + 36, fw, 300);
      ctx.fillStyle = "#646b80"; ctx.font = `600 26px ${body}`; ctx.fillText(label, fx, fy + 24);
      fy += 380;
    }
    y += 820;

    ctx.fillStyle = "#1b2130"; ctx.font = `800 44px ${display}`;
    y = wrap(ctx, d.title || d.garment, P, y, W - 2 * P, 52);
    ctx.font = `600 30px ${body}`; ctx.fillStyle = "#2e46d1";
    y = wrap(ctx, `Make: ${d.garment}`, P, y + 4, W - 2 * P, 40);
    if (d.notes) { ctx.fillStyle = "#1b2130"; ctx.font = `500 30px ${body}`; y = wrap(ctx, `How I want it: ${d.notes}`, P, y + 6, W - 2 * P, 40); }
    y += 24;

    ctx.fillStyle = "#1b2130"; ctx.font = `800 36px ${display}`; ctx.fillText("Fabric", P, y + 10); y += 56;
    const f = d.fabric;
    // colour swatches
    let sx = P;
    ctx.font = `500 26px ${body}`;
    for (const col of f.colors.slice(0, 5)) {
      ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(col.hex) ? col.hex : "#cccccc";
      ctx.beginPath(); ctx.arc(sx + 16, y - 9, 16, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,.15)"; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = "#1b2130"; ctx.fillText(col.name, sx + 42, y);
      sx += 42 + ctx.measureText(col.name).width + 30;
      if (sx > W - 200) break;
    }
    y += 46;
    ctx.font = `500 28px ${body}`; ctx.fillStyle = "#1b2130";
    const lines = [
      `Material: ${d.material || f.material}`,
      `Pattern: ${f.pattern}`,
      f.embellishment && !/^none$/i.test(f.embellishment) ? `Embellishment: ${f.embellishment}` : "",
      f.border && !/^none$/i.test(f.border) ? `Border: ${f.border}` : "",
      `Feel: ${f.texture}, ${f.sheen}, ${f.weight} weight, ${f.drape} drape`,
      f.care ? `Care: ${f.care}` : "",
    ].filter(Boolean);
    for (const l of lines) y = wrap(ctx, l, P, y, W - 2 * P, 38) + 4;
    y += 30;
  }

  // measurements
  ctx.fillStyle = "#1b2130"; ctx.font = `800 36px ${display}`; ctx.fillText("Measurements", P, y + 10); y += 30;
  const rows = FIELDS.filter((f) => typeof t.measurements[f.key] === "number");
  if (!rows.length) {
    ctx.font = `500 28px ${body}`; ctx.fillStyle = "#646b80";
    y = wrap(ctx, "No measurements saved. Please measure in person.", P, y + 40, W - 2 * P, 38);
  } else {
    const colW = (W - 2 * P) / 2;
    rows.forEach((f, i) => {
      const cx = P + (i % 2) * colW, cy = y + 30 + Math.floor(i / 2) * 76;
      ctx.fillStyle = "#f3f4f7"; ctx.beginPath(); ctx.roundRect(cx, cy, colW - 16, 64, 16); ctx.fill();
      const cm = t.measurements[f.key]!;
      // in the units they entered it in, with the other underneath for the tailor
      const [main, other] = f.key === "height"
        ? (t.heightUnits === "ftin" ? [feetInchesText(cm), `${toUnit(cm, "cm")} cm`] : [`${toUnit(cm, "cm")} cm`, feetInchesText(cm)])
        : t.units === "in" ? [`${toUnit(cm, "in")} in`, `${toUnit(cm, "cm")} cm`] : [`${toUnit(cm, "cm")} cm`, `${toUnit(cm, "in")} in`];
      ctx.fillStyle = "#646b80"; ctx.font = `500 26px ${body}`; ctx.fillText(f.label(t.kind), cx + 20, cy + 41);
      const right = cx + colW - 16 - 20;
      ctx.font = `500 22px ${body}`;
      const ow = ctx.measureText(other).width;
      ctx.fillStyle = "#9aa0ad"; ctx.fillText(other, right - ow, cy + 41);
      ctx.fillStyle = "#1b2130"; ctx.font = `700 30px ${body}`;
      ctx.fillText(main, right - ow - 12 - ctx.measureText(main).width, cy + 42);
    });
    y += 30 + Math.ceil(rows.length / 2) * 76;
  }
  y += 50;
  ctx.fillStyle = "#9aa0ad"; ctx.font = `500 24px ${body}`;
  ctx.fillText("Made with HangTag", P, y);
  y += 40;

  // trim to the content
  const out = document.createElement("canvas");
  out.width = W; out.height = Math.min(c.height, y + 20);
  out.getContext("2d")!.drawImage(c, 0, 0);
  return new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't make the card."))), "image/png"));
}
