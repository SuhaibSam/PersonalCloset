import {
  friendlyGeminiError, gemini, guard, IMAGE_MODEL, imageCallCost, json, readImage, recordUsage, REDRAW_RESERVE,
} from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

function prompt(description: string, box: number[] | null, light: boolean) {
  const where = box && box.length === 4
    ? ` It is the item in the region from ${(box[1] / 10).toFixed(0)}% to ${(box[3] / 10).toFixed(0)}% across and ${(box[0] / 10).toFixed(0)}% to ${(box[2] / 10).toFixed(0)}% down the photo.`
    : "";
  return `Create a professional e-commerce product photo of exactly ONE item from this photo: ${description}.${where}
Show ONLY that item. Remove everything else: hangers, people, hands, other clothes behind or next to it, furniture and the background.
Lay it out perfectly flat and symmetrical, front side facing the camera, smooth and wrinkle-free as if freshly ironed, sleeves and legs straight and neat, centred with a small margin around it.
Plain solid ${light ? "light grey (#d9d9d9)" : "pure white (#ffffff)"} background, soft even studio lighting, a very soft shadow only.
Keep the item exactly the same: identical colours, fabric texture, proportions, prints, printed text and lettering, logos, labels, seams, buttons and trims. Do not add, remove or invent any details.`;
}

export async function POST(req: Request) {
  const g = await guard(req, REDRAW_RESERVE);
  if ("error" in g) return g.error;
  try {
    const { base64, mimeType, form } = await readImage(req);
    const description = String(form.get("description") ?? "the main clothing item").slice(0, 1500);
    const box = JSON.parse(String(form.get("box") ?? "null"));
    const light = /\b(white|cream|ivory|off-white|light grey|light gray|silver)\b/i.test(String(form.get("color") ?? ""));

    const res = await gemini().models.generateContent({
      model: IMAGE_MODEL,
      contents: [{ role: "user", parts: [{ inlineData: { data: base64, mimeType } }, { text: prompt(description, box, light) }] }],
      config: {
        responseModalities: ["IMAGE"],
        imageConfig: { aspectRatio: "1:1", imageSize: "1K" },
      },
    });
    await recordUsage(g.user.id, "redraw", imageCallCost(res.usageMetadata));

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
