import { Type } from "@google/genai";
import { friendlyGeminiError, generate, guard, json, recordUsage, VISION_MODEL, visionCallCost } from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const PROMPT = `You are a textile expert in a fabric shop. Study this fabric closely (the first photo; a second photo, if sent, is a close-up of a detail or border of the same fabric).
Describe it so a tailor and an image designer can reproduce it exactly:
- name: a short shop-style name, e.g. "Emerald silk brocade with gold florals".
- colors: the main colours, most prominent first, each with a common name and a hex value.
- pattern: the pattern (solid, stripes, checks, floral, paisley, geometric, abstract, ikat, polka dot, animal print, ...) with motif size and spacing, e.g. "small gold paisleys, about 3 cm apart, in diagonal rows".
- embellishment: embroidery, zari/metallic thread, sequins, beads, mirror work, lace, prints, or "none", with where and how dense.
- border: describe any border, selvedge or pallu design (or "none").
- texture: surface and weave, e.g. "smooth satin face", "slubby linen weave", "crinkled crepe".
- sheen: matte, soft sheen, satin sheen or shiny/metallic.
- weight: sheer, light, medium or heavy. drape: fluid, soft, structured or stiff.
- material: your best guess (cotton, linen, silk, chiffon, georgette, satin, crepe, velvet, wool, denim, polyester, jacquard, brocade, lace, organza, net, chanderi, rayon/viscose, knit/jersey, leather or other), with confidence low/medium/high and a short reason.
- suits: 4-6 garments this fabric would suit best, considering its weight, drape and pattern.
- care: one short line of care advice for the likely material.
- backdrop: a plain studio backdrop that contrasts clearly with EVERY colour in the fabric: white, charcoal, green, blue or magenta.
If the photo isn't fabric (a finished garment is fine: describe its fabric), still describe the fabric you see.`;

export async function POST(req: Request) {
  const g = await guard(req, 0.01);
  if ("error" in g) return g.error;
  try {
    const form = await req.formData();
    const parts = [];
    for (const key of ["fabric", "detail"]) {
      const f = form.get(key);
      if (f instanceof Blob && f.size) {
        if (f.size > 4_000_000) return json({ error: "Photo is too large." }, 400);
        parts.push({ inlineData: { data: Buffer.from(await f.arrayBuffer()).toString("base64"), mimeType: f.type || "image/jpeg" } });
      }
    }
    if (!parts.length) return json({ error: "No photo sent." }, 400);
    const res = await generate({
      model: VISION_MODEL,
      contents: [{ role: "user", parts: [...parts, { text: PROMPT }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            colors: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: { type: Type.STRING }, hex: { type: Type.STRING } }, required: ["name", "hex"] } },
            pattern: { type: Type.STRING },
            embellishment: { type: Type.STRING },
            border: { type: Type.STRING },
            texture: { type: Type.STRING },
            sheen: { type: Type.STRING },
            weight: { type: Type.STRING },
            drape: { type: Type.STRING },
            material: { type: Type.STRING },
            material_confidence: { type: Type.STRING },
            material_reason: { type: Type.STRING },
            suits: { type: Type.ARRAY, items: { type: Type.STRING } },
            care: { type: Type.STRING },
            backdrop: { type: Type.STRING, enum: ["white", "charcoal", "green", "blue", "magenta"] },
          },
          required: ["name", "colors", "pattern", "embellishment", "texture", "sheen", "weight", "drape", "material", "suits", "backdrop"],
        },
      },
    }, "LOW");
    await recordUsage(g.user.id, "fabric", visionCallCost(res.usageMetadata));
    return json({ fabric: JSON.parse(res.text ?? "{}") });
  } catch (err) {
    console.error(err);
    return json({ error: friendlyGeminiError(err) }, 502);
  }
}
