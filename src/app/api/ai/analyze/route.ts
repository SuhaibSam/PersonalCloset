import { Type } from "@google/genai";
import { friendlyGeminiError, generate, guard, json, readImage, recordUsage, VISION_MODEL, visionCallCost } from "@/lib/server/ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const CATEGORIES = ["top", "bottom", "dress", "outerwear", "shoes", "bag", "jewelry", "accessory", "other"];
const FORMALITY = ["casual", "smart casual", "formal", "sport", "lounge"];

const PROMPT = `You are cataloguing clothes for a personal wardrobe app. Be precise and never guess.
List every distinct item in this photo that someone would add to their wardrobe: clothes, shoes, bags, wallets and cardholders, watches, jewellery (rings, bracelets, bangles, necklaces, chains, earrings, cufflinks), belts, hats and caps, sunglasses, scarves, hijabs and headscarves (folded, laid out or being worn), shawls and pashminas, abayas, ties and other accessories. Small items count too, even a single ring.
Ignore hangers, furniture, walls, floors, people's bodies, phones, keys, packaging and boxes.
A pair of shoes, socks, gloves or earrings is ONE item. Several identical bangles worn or laid together as a set can be ONE item; different pieces are separate items. Never list parts of a garment (sleeves, pockets, collars) as separate items.

For each item give:
- name: short and specific, e.g. "Navy crew-neck sweatshirt", "Black slim jeans", "White leather sneakers", "Dusty pink chiffon hijab". Use the word the wearer would use (hijab, shayla, abaya, kandura). Do not put the brand in the name.
  For long pieces of fabric worn on the head, neck or shoulders, end the name with exactly one of: hijab, dupatta or scarf. Clues: a dupatta is very long, often sheer, with decorative borders, lace, tassels, sequins or embroidery, and often matches a kurta suit; a hijab is usually plain or softly patterned chiffon, jersey, crepe, modal or pleated fabric (a shayla, khimar or underscarf is a hijab); a scarf is a printed silk or satin square, or wool or knit for winter. If it could be either a hijab or a scarf, say hijab.
- category: one of ${CATEGORIES.join(", ")} (bag = bags, wallets and cardholders; jewelry = jewellery and watches; hijabs, scarves and shawls = accessory; abayas = dress)
- color: the main colour in one or two plain words
- brand: ONLY if you can actually read it on a label, tag or printed logo in this photo, or the logo is unmistakable (e.g. the Nike swoosh, adidas three stripes). Otherwise null. Never infer a brand from style alone.
- brand_evidence: where you saw the brand ("neck label", "printed logo", "tag", ...) or null
- size: only if a size label is readable (e.g. "XL", "2XL", "32/34", "EU 42"), else null
- material: only if readable on a label or obvious (e.g. "denim", "leather", "knit", "gold-tone metal", "silver-tone metal", "stainless steel"), else null
- pattern: e.g. "solid", "striped", "checked", "graphic print", "floral", "colour block"
- formality: one of ${FORMALITY.join(", ")}
- seasons: any of spring, summer, autumn, winter that suit it
- tags: 2-5 short useful tags, e.g. "crew neck", "oversized", "long sleeve", "slogan print"
- description: a precise visual description so an artist could redraw it exactly from this photo: garment type, cut, fabric, every colour and where it is, exact printed text and logos (quote the text), trims, buttons, zips, pockets, hood, cuffs; for watches and jewellery: shape, metal colour, stones, dial colour and markers, strap or chain type, engravings; for hijabs and scarves: fabric (chiffon, jersey, silk, modal, crinkle…), sheen, pattern, edge finish (hem, fringe, lace, embroidery) and approximate shape (rectangle, square)
- box_2d: [ymin, xmin, ymax, xmax] of the item, normalised 0-1000
- fully_visible: false if the item is mostly hidden behind another item or cut off by the photo edge
- facing: for shoes only: which way the toes point in this photo: left, right, front (toward the camera) or other. null for everything else.
- fit: "men", "women" or "unisex" — who the item is cut for
- backdrop: the studio background colour that contrasts most strongly with EVERY colour on the item, including soles, collars, cuffs, stitching, prints and logos. One of: white, charcoal, green, blue, magenta. E.g. a white shirt or brown shoes with white soles → not white; a navy suit → white; a black and white sneaker → green or magenta.`;

const nullableString = { type: Type.STRING, nullable: true };

export async function POST(req: Request) {
  const g = await guard(req, 0.01);
  if ("error" in g) return g.error;
  try {
    const { base64, mimeType, form } = await readImage(req);
    const worn = form.get("mode") === "worn";
    const shop = form.get("mode") === "shop";
    const res = await generate({
      model: VISION_MODEL,
      contents: [{
        role: "user",
        parts: [
          { inlineData: { data: base64, mimeType } },
          { text: PROMPT + (worn ? "\nThe photo shows a person wearing an outfit: list each piece they are wearing." : "")
            + (shop ? "\nThe photo was taken while shopping: in a store (on a hanger, a rack, a shelf or a mannequin) or a screenshot of an online shop (possibly worn by a model). List the piece(s) being shown for sale as the main subject. If a model is wearing it, ALSO list the other main clothes the model wears that can be seen well (e.g. the abaya, dress, top or trousers worn with a hijab), so the product can be tried on the way it is styled. Ignore hangers, racks, price tags, background products, small accessories that aren't the product, and any website text or buttons." : "") },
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
                  brand: nullableString,
                  brand_evidence: nullableString,
                  size: nullableString,
                  material: nullableString,
                  pattern: nullableString,
                  formality: { type: Type.STRING, enum: FORMALITY },
                  seasons: { type: Type.ARRAY, items: { type: Type.STRING } },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  description: { type: Type.STRING },
                  box_2d: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  fully_visible: { type: Type.BOOLEAN },
                  backdrop: { type: Type.STRING, enum: ["white", "charcoal", "green", "blue", "magenta"] },
                  facing: { type: Type.STRING, nullable: true, enum: ["left", "right", "front", "other"] },
                  fit: { type: Type.STRING, enum: ["men", "women", "unisex"] },
                },
                required: ["name", "category", "color", "description", "box_2d", "fully_visible"],
              },
            },
          },
          required: ["items"],
        },
      },
    }, "LOW");
    await recordUsage(g.user.id, "analyze", visionCallCost(res.usageMetadata));
    const parsed = JSON.parse(res.text ?? "{}");
    return json({ items: Array.isArray(parsed.items) ? parsed.items.slice(0, 30) : [] });
  } catch (err) {
    console.error(err);
    return json({ error: friendlyGeminiError(err) }, 502);
  }
}
