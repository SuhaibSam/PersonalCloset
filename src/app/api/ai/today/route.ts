import { Type } from "@google/genai";
import { friendlyGeminiError, generate, guard, json, recordUsage, VISION_MODEL, visionCallCost } from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 60;

type Piece = { id: string; name: string; category: string; color?: string | null; formality?: string | null; seasons?: string[]; tags?: string[]; last_worn?: string | null; wear_count?: number; favorite?: boolean; material?: string | null };

/** Suggest outfits for today from the person's own closet, for the weather and occasion. */
export async function POST(req: Request) {
  const g = await guard(req, 0.02);
  if ("error" in g) return g.error;
  try {
    const body = await req.json();
    const pieces: Piece[] = Array.isArray(body.items) ? body.items.slice(0, 400) : [];
    if (pieces.length < 2) return json({ error: "Add a few more clothes to your closet first." }, 400);
    const today = String(body.today ?? "").slice(0, 40);
    const weather = String(body.weather ?? "unknown").slice(0, 300);
    const occasion = String(body.occasion ?? "anything").slice(0, 60);
    const note = String(body.note ?? "").slice(0, 200);
    const avoid: string[][] = Array.isArray(body.avoid) ? body.avoid.slice(0, 12) : [];
    const body_ = body.body === "women" ? "a woman" : body.body === "men" ? "a man" : "the owner";

    const list = pieces.map((p) => [
      p.id, p.name, p.category, p.color ?? "", p.formality ?? "", (p.seasons ?? []).join("/"), p.material ?? "",
      (p.tags ?? []).slice(0, 4).join("/"),
      p.last_worn ? `last worn ${p.last_worn}` : "never worn", `worn ${p.wear_count ?? 0}x`, p.favorite ? "favourite" : "",
    ].join(" | ")).join("\n");

    const prompt = `You are a thoughtful personal stylist. Pick outfits for ${body_} to wear today, using ONLY clothes from their closet below.
Today: ${today}
Weather where they are: ${weather}
Occasion: ${occasion}${note ? `\nTheir note: ${note}` : ""}

Rules:
- Suggest 3 different, complete outfits. Each outfit is a top + bottoms (or a dress / abaya / jumpsuit), plus shoes if they own any; add outerwear only if the weather calls for it; add at most 2 accessories, bag or jewellery that really suit it.
- Dress for the weather: in heat, choose light breathable fabrics and short sleeves or linen, and skip jackets; in cold or rain, layer up.
- Match the occasion's formality. Colours and styles must go well together.
- Prefer pieces they haven't worn recently; avoid anything worn in the last 2 days. Favourites are welcome.
- Never put two pieces of the same kind together (two pairs of trousers, two pairs of shoes).
- Use the exact ids from the list.${avoid.length ? `\n- Do not repeat these outfits they have already seen:\n${avoid.map((a) => a.join(", ")).join("\n")}` : ""}
- title: a short name for the look (2-4 words). why: one friendly sentence on why it works today (mention the weather or occasion).

Closet (id | name | category | colour | formality | seasons | material | tags | last worn | times worn | favourite):
${list}`;

    const res = await generate({
      model: VISION_MODEL,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            outfits: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  item_ids: { type: Type.ARRAY, items: { type: Type.STRING } },
                  why: { type: Type.STRING },
                },
                required: ["title", "item_ids", "why"],
              },
            },
          },
          required: ["outfits"],
        },
      },
    }, "LOW");
    await recordUsage(g.user.id, "today", visionCallCost(res.usageMetadata));
    const ids = new Set(pieces.map((p) => p.id));
    const parsed = JSON.parse(res.text ?? "{}");
    const outfits = (Array.isArray(parsed.outfits) ? parsed.outfits : [])
      .map((o: { title?: string; item_ids?: string[]; why?: string }) => ({
        title: String(o.title ?? "Today's look").slice(0, 60),
        why: String(o.why ?? "").slice(0, 300),
        item_ids: [...new Set((o.item_ids ?? []).filter((id) => ids.has(id)))],
      }))
      .filter((o: { item_ids: string[] }) => o.item_ids.length >= 2)
      .slice(0, 3);
    return json({ outfits });
  } catch (err) {
    console.error(err);
    return json({ error: friendlyGeminiError(err) }, 502);
  }
}
