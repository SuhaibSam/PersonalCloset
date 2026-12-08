import { Type } from "@google/genai";
import { friendlyGeminiError, gemini, guard, json, readImage, recordUsage, VISION_MODEL, visionCallCost } from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const CATEGORIES = ["top", "bottom", "dress", "outerwear", "shoes", "bag", "accessory", "other"];

const PROMPT = `You are cataloguing clothes for a personal wardrobe app.
List every distinct clothing item, pair of shoes, bag or accessory in this photo that someone would add to their wardrobe.
Ignore hangers, furniture, walls, floors, people's bodies, packaging, text on the background and anything that is not clothing.
A pair of shoes, socks or gloves is ONE item. Do not list parts of a garment (sleeves, pockets, collars) as separate items.
For each item give:
- name: short and specific, e.g. "Navy crew-neck sweatshirt", "Black slim jeans", "White leather sneakers"
- category: one of ${CATEGORIES.join(", ")}
- color: the main colour as one or two plain words
- description: a precise visual description so an artist could redraw it exactly from this photo: garment type, cut, fabric, every colour and where it is, exact printed text and logos (quote the text), trims, buttons, zips, pockets, hood, cuffs
- box_2d: [ymin, xmin, ymax, xmax] of the item, normalised 0-1000
- fully_visible: false if the item is mostly hidden behind another item or cut off by the photo edge
- seasons: any of spring, summer, autumn, winter that suit it`;

export async function POST(req: Request) {
  const g = await guard(req, 0.01);
  if ("error" in g) return g.error;
  try {
    const { base64, mimeType, form } = await readImage(req);
    const worn = form.get("mode") === "worn";
    const res = await gemini().models.generateContent({
      model: VISION_MODEL,
      contents: [{
        role: "user",
        parts: [
          { inlineData: { data: base64, mimeType } },
          { text: PROMPT + (worn ? "\nThe photo shows a person wearing an outfit: list each piece they are wearing." : "") },
        ],
      }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  category: { type: Type.STRING, enum: CATEGORIES },
                  color: { type: Type.STRING },
                  description: { type: Type.STRING },
                  box_2d: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  fully_visible: { type: Type.BOOLEAN },
                  seasons: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ["name", "category", "color", "description", "box_2d", "fully_visible"],
              },
            },
          },
          required: ["items"],
        },
      },
    });
    await recordUsage(g.user.id, "analyze", visionCallCost(res.usageMetadata));
    const parsed = JSON.parse(res.text ?? "{}");
    return json({ items: Array.isArray(parsed.items) ? parsed.items.slice(0, 10) : [] });
  } catch (err) {
    console.error(err);
    return json({ error: friendlyGeminiError(err) }, 502);
  }
}
