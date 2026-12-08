import { Type } from "@google/genai";
import { friendlyGeminiError, gemini, guard, json, readImage, recordUsage, VISION_MODEL, visionCallCost } from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const PROMPT = `This is a photo of a clothing label or tag (neck label, care label, or swing tag).
Read it carefully and return only what is actually printed. Use null for anything you cannot read.
- brand: the brand name as printed
- size: the size as printed (e.g. "XL", "2XL", "M / 40", "32W 34L", "EU 42")
- material: the fabric composition, e.g. "60% cotton, 40% polyester"
- care: short care instructions in words, e.g. "Machine wash 30°C, do not tumble dry" (translate care symbols if clear)
- made_in: country of manufacture if printed`;

const s = { type: Type.STRING, nullable: true };

export async function POST(req: Request) {
  const g = await guard(req, 0.01);
  if ("error" in g) return g.error;
  try {
    const { base64, mimeType } = await readImage(req);
    const res = await gemini().models.generateContent({
      model: VISION_MODEL,
      contents: [{ role: "user", parts: [{ inlineData: { data: base64, mimeType } }, { text: PROMPT }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: { type: Type.OBJECT, properties: { brand: s, size: s, material: s, care: s, made_in: s } },
      },
    });
    await recordUsage(g.user.id, "label", visionCallCost(res.usageMetadata));
    return json(JSON.parse(res.text ?? "{}"));
  } catch (err) {
    console.error(err);
    return json({ error: friendlyGeminiError(err) }, 502);
  }
}
