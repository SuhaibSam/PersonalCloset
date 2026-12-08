import { BACKDROPS } from "@/lib/vision/matte";
import {
  friendlyGeminiError, generate, guard, IMAGE_MODEL, imageCallCost, json, readImage, recordUsage, REDRAW_RESERVE,
} from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

const SMALL = new Set(["jewelry", "bag", "accessory", "shoes"]);

const SCARF = /\b(hijab|headscarf|head scarf|scarf|shawl|pashmina|shayla|khimar|niqab|stole|bandana|dupatta|turban)\b/i;

function arrangement(category: string, description: string, back: boolean) {
  const side = back ? "back side facing the camera (show the back exactly as in the photo)" : "front side facing the camera";
  if (category === "accessory" && SCARF.test(description)) {
    return "Present it like a hijab and scarf boutique catalogue photo: the fabric neatly folded into a soft, even rectangle, with one end draped open in a gentle loose fold so the full colour, pattern, texture and edge finish (hem, fringe, lace, embroidery) are clearly visible. Smooth, no creases, no person, no mannequin, no pins.";
  }
  if (category === "jewelry") {
    return "Arrange it as a clean jewellery catalogue shot: watches with the strap laid open or closed in a neat curve and the dial facing the camera, bracelets and bangles as neat circles, rings upright, necklaces and chains laid in a smooth curve, clasp closed. Show the item large in the frame.";
  }
  if (SMALL.has(category)) {
    return `Show it as a clean catalogue product shot (shoes as a neat pair at a slight angle), ${back ? "seen from the back" : "seen from the front"}, upright, perfectly in shape and centred, with a small margin around it.`;
  }
  // Avatar add-on: lay garments in the avatar's pose so they fit the figure when dressed.
  const pose = process.env.NEXT_PUBLIC_AVATAR !== "off"
    ? "sleeves hanging down and angled slightly outward, about 12 degrees away from the body like the relaxed arms of a shop mannequin; trouser legs straight and parallel"
    : "sleeves and legs straight and neat";
  return `Lay it out perfectly flat and symmetrical, ${side}, smooth and wrinkle-free as if freshly ironed, ${pose}, centred with a small margin around it.`;
}

function prompt(description: string, box: number[] | null, backdrop: string, category: string, back: boolean) {
  const where = box && box.length === 4
    ? ` It is the item in the region from ${(box[1] / 10).toFixed(0)}% to ${(box[3] / 10).toFixed(0)}% across and ${(box[0] / 10).toFixed(0)}% to ${(box[2] / 10).toFixed(0)}% down the photo.`
    : "";
  const intro = back
    ? `This photo shows the BACK of this item: ${description}. Create a professional e-commerce product photo of the item's BACK view, exactly as it appears in this photo (back prints, text, logos, yoke, seams and labels).`
    : `Create a professional e-commerce product photo of exactly ONE item from this photo: ${description}.${where}`;
  return `${intro}
Show ONLY that item. Remove everything else: hangers, people, hands, other clothes behind or next to it, furniture and the background.
${arrangement(category, description, back)}
Background: one plain solid ${BACKDROPS[backdrop]}, completely flat and uniform right up to the edges of the image.
Soft even studio lighting. Absolutely no shadow (not even a contact shadow under the item), no reflection, no floor, no gradient, no vignette.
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
    // The analysis picks a backdrop that contrasts with every colour on the item; otherwise:
    // light items go on charcoal, everything else on white.
    const light = /\b(white|cream|ivory|off-white|ecru|beige|sand|stone|oatmeal|nude|champagne|light|pale|pastel|silver|lemon|baby)\b/i
      .test(String(form.get("color") ?? ""));
    const asked = String(form.get("backdrop") ?? "");
    const backdrop = BACKDROPS[asked] ? asked : light ? "charcoal" : "white";

    const res = await generate({
      model: IMAGE_MODEL,
      contents: [{ role: "user", parts: [{ inlineData: { data: base64, mimeType } }, { text: prompt(description, box, backdrop, category, form.get("side") === "back") }] }],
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
