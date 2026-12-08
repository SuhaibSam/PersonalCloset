import {
  friendlyGeminiError, generate, guard, IMAGE_MODEL, imageCallCost, json, readImage, recordUsage, REDRAW_RESERVE,
} from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

const SMALL = new Set(["jewelry", "bag", "accessory", "shoes"]);

function prompt(description: string, box: number[] | null, light: boolean, category: string) {
  const where = box && box.length === 4
    ? ` It is the item in the region from ${(box[1] / 10).toFixed(0)}% to ${(box[3] / 10).toFixed(0)}% across and ${(box[0] / 10).toFixed(0)}% to ${(box[2] / 10).toFixed(0)}% down the photo.`
    : "";
  return `Create a professional e-commerce product photo of exactly ONE item from this photo: ${description}.${where}
Show ONLY that item. Remove everything else: hangers, people, hands, other clothes behind or next to it, furniture and the background.
${SMALL.has(category)
    ? category === "jewelry"
      ? "Arrange it as a clean jewellery catalogue shot: watches with the strap laid open or closed in a neat curve and the dial facing the camera, bracelets and bangles as neat circles, rings upright, necklaces and chains laid in a smooth curve, clasp closed. Show the item large in the frame."
      : "Show it as a clean catalogue product shot from the front (shoes as a neat pair at a slight angle), upright, perfectly in shape and centred, with a small margin around it."
    : "Lay it out perfectly flat and symmetrical, front side facing the camera, smooth and wrinkle-free as if freshly ironed, sleeves and legs straight and neat, centred with a small margin around it."}
Plain solid ${light ? "dark charcoal grey (#5a5a5a)" : "pure white (#ffffff)"} background, soft even studio lighting, no shadow and no reflection, the background completely flat and uniform right up to the edges.
Keep the item exactly the same: identical colours, fabric texture, proportions, prints, printed text and lettering, logos, labels, seams, buttons and trims. Do not add, remove or invent any details.`;
}

export async function POST(req: Request) {
  const g = await guard(req, REDRAW_RESERVE);
  if ("error" in g) return g.error;
  try {
    const { base64, mimeType, form } = await readImage(req);
    const description = String(form.get("description") ?? "the main clothing item").slice(0, 1500);
    const box = JSON.parse(String(form.get("box") ?? "null"));
    const category = String(form.get("category") ?? "");
    // Light items go on dark grey, everything else on white, so the item always stands out from its background.
    const light = /\b(white|cream|ivory|off-white|ecru|beige|sand|stone|oatmeal|nude|champagne|light|pale|pastel|silver|lemon|baby)\b/i
      .test(String(form.get("color") ?? ""));

    const res = await generate({
      model: IMAGE_MODEL,
      contents: [{ role: "user", parts: [{ inlineData: { data: base64, mimeType } }, { text: prompt(description, box, light, category) }] }],
      config: {
        responseModalities: ["IMAGE"],
        imageConfig: { aspectRatio: "1:1", imageSize: "1K" },
      },
    }, "MINIMAL");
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
