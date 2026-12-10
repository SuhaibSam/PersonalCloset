import { Type } from "@google/genai";
import { friendlyGeminiError, generate, guard, json, readImage, recordUsage, VISION_MODEL, visionCallCost } from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 60;

// Reference points on a hijab picture, so it can be placed on the mannequin exactly
// (its shoulders on the mannequin's shoulders) instead of guessing from its outline.
const PROMPT = `This is a product photo of a hijab (head scarf) as it is worn, on an invisible head and shoulders.
Find these points on the IMAGE, as [y, x] normalised to 0-1000 (y down from the top, x across from the left):
- left_shoulder: the outer top of the wearer's shoulder on the LEFT side of the image: the point where the fabric bends over the (invisible) shoulder and starts to fall down the arm (the "shoulder dent").
- right_shoulder: the same on the RIGHT side of the image.
- chin: the bottom-centre of the face opening (where the chin would be).
- crown: the top-centre of the head.
Estimate a shoulder from the drape's shape if the fabric hides it. Use null for a point only if the photo is not a worn hijab at all (e.g. a folded scarf), and then set worn to false.`;

const point = { type: Type.ARRAY, items: { type: Type.NUMBER }, nullable: true };

export async function POST(req: Request) {
  const g = await guard(req, 0.01);
  if ("error" in g) return g.error;
  try {
    const { base64, mimeType } = await readImage(req);
    const res = await generate({
      model: VISION_MODEL,
      contents: [{ role: "user", parts: [{ inlineData: { data: base64, mimeType } }, { text: PROMPT }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: { worn: { type: Type.BOOLEAN }, left_shoulder: point, right_shoulder: point, chin: point, crown: point },
          required: ["worn"],
        },
      },
    }, "LOW");
    await recordUsage(g.user.id, "landmarks", visionCallCost(res.usageMetadata));
    return json(JSON.parse(res.text ?? "{}"));
  } catch (err) {
    console.error(err);
    return json({ error: friendlyGeminiError(err) }, 502);
  }
}
