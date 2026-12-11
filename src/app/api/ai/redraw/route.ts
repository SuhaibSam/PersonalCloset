import { BACKDROPS } from "@/lib/vision/matte";
import { DUPATTA, dupattaWorn } from "@/lib/drape";
import {
  friendlyGeminiError, generate, guard, IMAGE_MODEL, imageCallCost, json, readImage, recordUsage, REDRAW_RESERVE,
} from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 120;

const SMALL = new Set(["jewelry", "bag", "accessory", "shoes"]);
const KINDS = new Set(["hijab", "dupatta", "scarf"]);

const SCARF = /\b(hijab|headscarf|head scarf|scarf|shawl|pashmina|shayla|khimar|niqab|stole|bandana|dupatta|turban)\b/i;

// Avatar add-on: with the outfit "look" on, clothes are shown on an invisible mannequin
// (worn 3D shape, front view) so pieces line up when combined into an outfit.
const GHOST = process.env.NEXT_PUBLIC_AVATAR !== "off";

function arrangement(category: string, description: string, back: boolean, wearer: string, build = "", kind = "") {
  const view = back ? "seen from the back (show the back exactly as in the photo)" : "seen straight from the front";
  if (category === "accessory" && (kind || SCARF.test(description))) {
    // the kind the person chose (hijab, dupatta or scarf) wins over words in the description
    if (GHOST && (kind ? kind === "hijab" : /\b(hijab|headscarf|head scarf|shayla|khimar|turban)\b/i.test(description))) {
      return `Show it as an invisible-mannequin (ghost mannequin) product photo: the hijab wrapped and draped around an invisible ${wearer} head exactly as it is normally worn, front view, falling softly over the shoulders and upper chest, with the face opening left empty (no face, no skin, no hair, no mannequin visible). Smooth, neat drape so the full colour, pattern, texture and edge finish (hem, fringe, lace, embroidery) are clearly visible. No pins.
Framing (always the same, so every hijab lines up): the invisible wearer faces the camera squarely, centred, with the head, neck and BOTH shoulders inside the picture; the hijab clearly shows the shape of both shoulders where it bends over them. The two shoulders span about half the width of the image, the top of the head is about one tenth from the top edge, and the drape continues below the shoulders (it may reach the bottom edge if it is long).
Real adult proportions, never a big or doll-like head: the wrapped head is about 45% as wide as the shoulders, the face opening about 30% as wide as the shoulders, and from the top of the head to the chin is about 60% of the shoulder width, with a normal neck length between the chin and the shoulders.`;
    }
    // a dupatta: worn on the shoulders, so the Look can drape it the same way
    if (GHOST && (kind ? kind === "dupatta" : DUPATTA.test(description))) return dupattaWorn(wearer);
    return "Present it like a hijab and scarf boutique catalogue photo: the fabric neatly folded into a soft, even rectangle, with one end draped open in a gentle loose fold so the full colour, pattern, texture and edge finish (hem, fringe, lace, embroidery) are clearly visible. Smooth, no creases, no person, no mannequin, no pins.";
  }
  if (category === "jewelry") {
    return "Arrange it as a clean jewellery catalogue shot: watches with the strap laid open or closed in a neat curve and the dial facing the camera, bracelets and bangles as neat circles, rings upright, necklaces and chains laid in a smooth curve, clasp closed. Show the item large in the frame.";
  }
  if (category === "shoes") {
    return "Show the pair as a clean catalogue product shot in the SAME viewing angle as in the photo (if the shoes are seen from the side, keep the side profile; if from three-quarters, keep three-quarters). If the photo shows them only from directly above or straight from the front, use the classic three-quarter side view instead. Place the two shoes neatly side by side, both pointing the same way, perfectly in shape, laces neat.";
  }
  if (category === "bag") {
    return "Show it as a clean catalogue product shot from a three-quarter front angle so its depth, shape and front details are visible, standing upright, perfectly in shape, handles or strap arranged neatly above it.";
  }
  if (category === "accessory") {
    if (/\b(cap|hat|beanie|beret|fedora|visor|bucket hat)\b/i.test(description)) {
      return "Show it as a clean catalogue product shot turned slightly to the side (three-quarter view) so the front and the brim or shape are both visible, perfectly in shape.";
    }
    return "Show it as a clean catalogue product shot, perfectly in shape and centred, with a small margin around it.";
  }
  if (SMALL.has(category)) {
    return "Show it as a clean catalogue product shot, perfectly in shape and centred, with a small margin around it.";
  }
  if (GHOST) {
    const women = wearer === "women's", men = wearer === "men's";
    const torso = women
      ? "shaped by an invisible women's form: a soft, natural bust and a gently defined waist, the fabric following the figure naturally the way it does when worn (modest and true to the garment's cut)"
      : men
        ? "shaped by an invisible men's form: broad shoulders and a flat, rounded chest"
        : "shaped by an invisible body: shoulders and chest rounded";
    const shirt = /\b(shirt|blouse|oxford|button[- ]?(down|up)|collared)\b/i.test(description)
      && !/\b(t-?shirt|tee|polo|sweatshirt|tank)\b/i.test(description);
    const tee = /\b(t-?shirt|tee|tank|vest|polo|top|camisole)\b/i.test(description);
    const part = category === "bottom"
      ? `the trousers, shorts or skirt are filled out by invisible ${women ? "women's " : men ? "men's " : ""}hips and legs: the waistband is open and round so the inside back of the waistband is visible, each leg is a rounded 3D tube with natural volume and soft shading, creases straight, legs hanging straight and slightly apart`
      : shirt
        ? `the shirt is ${torso}, with natural volume and soft shading: collar standing up and closed around an invisible neck with the collar points down, buttoned up, the inside back of the collar visible through the neckline, sleeves filled out as rounded 3D tubes hanging down slightly away from the body, cuffs closed`
        : tee
          ? `the top is ${torso}, with natural volume and soft shading: the neckline is open and round so the inside back of the neckline and its label area are visible, the short or long sleeves are filled out as rounded 3D openings angled slightly down and away from the body, the hem curving gently around the invisible body instead of lying straight and flat`
          : `the garment is ${torso}, with natural volume and soft shading: the inside back of the neckline visible, sleeves filled out as rounded 3D tubes hanging down slightly away from the body`;
    return `Show it as a 3D invisible-mannequin (ghost mannequin) e-commerce photo, ${view}. It must NOT be a flat lay: not lying on a surface, not folded, no flat outline. ${part[0].toUpperCase() + part.slice(1)}. ${build ? `The invisible mannequin has the body of ${build}: the garment fits that body and drapes naturally over its proportions. ` : ""}The ${wearer} mannequin is completely invisible: no body, no skin, no mannequin parts, no hanger. Smooth and wrinkle-free as if freshly steamed, symmetrical, centred with a small margin around it.`;
  }
  const side = back ? "back side facing the camera (show the back exactly as in the photo)" : "front side facing the camera";
  return `Lay it out perfectly flat and symmetrical, ${side}, smooth and wrinkle-free as if freshly ironed, sleeves and legs straight and neat, centred with a small margin around it.`;
}

function prompt(description: string, box: number[] | null, backdrop: string, category: string, back: boolean, wearer: string, build = "", kind = "") {
  const where = box && box.length === 4
    ? ` It is the item in the region from ${(box[1] / 10).toFixed(0)}% to ${(box[3] / 10).toFixed(0)}% across and ${(box[0] / 10).toFixed(0)}% to ${(box[2] / 10).toFixed(0)}% down the photo.`
    : "";
  const intro = back
    ? `This photo shows the BACK of this item: ${description}. Create a professional e-commerce product photo of the item's BACK view, exactly as it appears in this photo (back prints, text, logos, yoke, seams and labels).`
    : `Create a professional e-commerce product photo of exactly ONE item from this photo: ${description}.${where}`;
  return `${intro}
Show ONLY that item. Remove everything else: hangers, people, hands, other clothes behind or next to it, furniture and the background.
${arrangement(category, description, back, wearer, build, kind)}
Background: one plain solid ${BACKDROPS[backdrop]}, completely flat and uniform right up to the edges of the image.
Soft even studio lighting. Absolutely no shadow (not even a contact shadow under the item), no visible mannequin or stand, no reflection, no floor, no gradient, no vignette.
Keep the item exactly the same: identical colours, fabric texture, proportions, prints, printed text and lettering, logos, labels, seams, buttons and trims. Do not add, remove or invent any details.
Prints, text and logos must read the right way round, exactly as on the real item: never mirrored or flipped.`;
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
      contents: [{ role: "user", parts: [{ inlineData: { data: base64, mimeType } }, { text: prompt(description, box, backdrop, category, form.get("side") === "back", form.get("fit") === "women" ? "women's" : form.get("fit") === "men" ? "men's" : "", String(form.get("build") ?? "").replace(/[^\p{L}\p{N} ,()'-]/gu, "").slice(0, 200), KINDS.has(String(form.get("kind"))) ? String(form.get("kind")) : "") }] }],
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
