import { BACKDROPS } from "@/lib/vision/matte";
import { DUPATTA, dupattaWorn } from "@/lib/drape";
import { friendlyGeminiError, generate, guard, IMAGE_MODEL, imageCallCost, json, recordUsage, REDRAW_RESERVE } from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

const clean = (v: FormDataEntryValue | null, n = 400) => String(v ?? "").replace(/[<>{}]/g, "").slice(0, n);

/** Draping pieces need their own description of how they're shown. */
function presentation(garment: string, wearer: string) {
  const g = garment.toLowerCase();
  if (/saree|sari/.test(g)) return `draped on an invisible ${wearer} mannequin in the classic Nivi style: pleats tucked at the front waist, the pallu taken over the left shoulder and falling down the back so its border and design show, worn with a matching fitted blouse in the same fabric (or a complementary plain blouse if the fabric is heavily patterned)`;
  if (/lehenga|ghagra/.test(g)) return `as a full lehenga set on an invisible ${wearer} mannequin: a flared floor-length skirt with volume, a fitted choli in the same or coordinating fabric, and a dupatta draped over one shoulder`;
  if (DUPATTA.test(g)) return `worn as described below.\n${dupattaWorn(wearer)}\n`;
  if (/dupatta|shawl|stole|scarf|hijab|shayla/.test(g)) return `draped over the shoulders of an invisible ${wearer} mannequin so the full width, pattern and border show`;
  if (/abaya|kaftan|kandura|thobe|dishdasha|jalabiya|gown|maxi/.test(g)) return `on an invisible ${wearer} mannequin, full length to the floor, falling naturally with real volume and movement`;
  return `on an invisible ${wearer} mannequin (ghost mannequin), filled out with real 3D volume, NOT a flat lay`;
}

export async function POST(req: Request) {
  const g = await guard(req, REDRAW_RESERVE);
  if ("error" in g) return g.error;
  try {
    const form = await req.formData();
    // Each photo goes in with a label saying what it is, so the AI never mixes them up.
    const LABEL: Record<string, string> = {
      fabric: "Photo of the FABRIC:",
      detail: "Close-up of a detail or border of the same fabric:",
      shape: "SHAPE REFERENCE (only for the cut and silhouette; do not use its colours, fabric or pattern):",
    };
    const parts: ({ text: string } | { inlineData: { data: string; mimeType: string } })[] = [];
    const sent = new Set<string>();
    for (const key of ["fabric", "detail", "shape"]) {
      const f = form.get(key);
      if (f instanceof Blob && f.size) {
        if (f.size > 4_000_000) return json({ error: "Photo is too large." }, 400);
        parts.push({ text: LABEL[key] }, { inlineData: { data: Buffer.from(await f.arrayBuffer()).toString("base64"), mimeType: f.type || "image/jpeg" } });
        sent.add(key);
      }
    }
    if (!sent.has("fabric")) return json({ error: "No fabric photo sent." }, 400);
    const garment = clean(form.get("garment"), 80) || "a shirt";
    const notes = clean(form.get("notes"), 500);
    const fabric = clean(form.get("fabric_text"), 1200);
    const material = clean(form.get("material"), 60);
    const wearer = form.get("fit") === "women" ? "women's" : form.get("fit") === "men" ? "men's" : "";
    const build = clean(form.get("build"), 200);
    const backdrop = BACKDROPS[String(form.get("backdrop"))] ? String(form.get("backdrop")) : "white";

    const shape = sent.has("shape") ? `
The customer has also sent a SHAPE REFERENCE photo of a piece they love. Make the ${garment} in the same cut and silhouette: the same overall shape and length, neckline, sleeves (length and shape), fit through the body, waist, skirt or trouser shape and flare, collar, slits, pleats, gathers, layers and details like yokes or panels. Copy ONLY the shape. Do NOT copy its colours, fabric, print, embroidery or embellishment: everything is made in the customer's fabric. Ignore any person, face, background, jewellery or other clothes in that photo. If the reference is a different kind of piece than the ${garment}, take its style cues (neckline, sleeves, fit, length) and apply them to the ${garment}.` : "";

    const text = `You are a fashion designer and a master tailor. You are given the customer's fabric${sent.has("detail") ? " (with a close-up of its detail or border)" : ""}${sent.has("shape") ? " and a photo showing the shape they want" : ""}, ${sent.size > 1 ? "each " : ""}labelled above.
Design ${garment} made from EXACTLY this fabric, and show it as a professional e-commerce product photo, front view, ${presentation(garment, wearer)}.${build ? ` The invisible mannequin has the body of ${build}, and the piece is tailored to fit that body.` : ""}
The fabric: ${fabric}${material ? ` The material is ${material}.` : ""}
Keep the fabric completely faithful: the same colours, the same pattern at a realistic scale for a real garment, the same motifs, embroidery, metallic thread, sequins or prints, and the same sheen and texture. If the fabric has a border, use it where a tailor would (hems, cuffs, the pallu, the neckline). The fabric must hang and fold the way this material really does (${material || "its material"}).
${shape}
${notes ? `The customer wants: ${notes}. Follow these wishes closely${sent.has("shape") ? " (where they differ from the shape reference, these wishes win)" : ""}.` : sent.has("shape") ? "" : "Choose a classic, flattering cut that suits this fabric."}
Make it look like a real, well-made piece a skilled tailor could sew: realistic seams, finishing, lining where needed and proportions.
The mannequin is completely invisible: no body, no skin, no face, no hands, no mannequin parts, no hanger, no stand.
Background: one plain solid ${BACKDROPS[backdrop]}, completely flat and uniform right up to the edges. Soft even studio lighting. No shadow, no floor, no reflection, no gradient, no text or watermark. Centred with a small margin around it.`;

    const res = await generate({
      model: IMAGE_MODEL,
      contents: [{ role: "user", parts: [...parts, { text }] }],
      config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1", imageSize: "1K" } },
    }, "MINIMAL");
    await recordUsage(g.user.id, "design", imageCallCost(res.usageMetadata));
    const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    if (!part?.inlineData?.data) {
      const reason = res.candidates?.[0]?.finishReason ?? res.promptFeedback?.blockReason ?? "no image returned";
      return json({ error: `Gemini didn't return an image (${reason}).` }, 502);
    }
    return new Response(Buffer.from(part.inlineData.data, "base64"), {
      headers: { "content-type": part.inlineData.mimeType || "image/png", "cache-control": "no-store" },
    });
  } catch (err) {
    console.error(err);
    return json({ error: friendlyGeminiError(err) }, 502);
  }
}
