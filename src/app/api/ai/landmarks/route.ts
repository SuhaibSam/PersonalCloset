import { readPhoto } from "@/lib/server/photos";
import { Type } from "@google/genai";
import { createClient } from "@supabase/supabase-js";

import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";
import { admin, friendlyGeminiError, generate, guard, json, recordUsage, requestUser, VISION_MODEL, visionCallCost } from "@/lib/server/ai";
import type { HemFit, HijabFit } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

// Reference points on a hijab or dupatta picture, so it can be placed on the mannequin exactly
// (its shoulders on the mannequin's shoulders) instead of guessing from its outline.
// And a top's front hem, when its back hangs lower than its front (kind "hem").
const PROMPT = `This is a product photo of a hijab (head scarf) as it is worn, on an invisible head and shoulders.
Find these points on the IMAGE, as [y, x] normalised to 0-1000 (y down from the top, x across from the left):
- left_shoulder: the outer top of the wearer's shoulder on the LEFT side of the image: the point where the fabric bends over the (invisible) shoulder and starts to fall down the arm (the "shoulder dent").
- right_shoulder: the same on the RIGHT side of the image.
- chin: the bottom-centre of the face opening (where the chin would be).
- crown: the top-centre of the head.
Estimate a shoulder from the drape's shape if the fabric hides it. Use null for a point only if the photo is not a worn hijab at all (e.g. a folded scarf), and then set worn to false.`;

const DUPATTA_PROMPT = `This is a product photo of a dupatta (a long scarf) worn draped over an invisible wearer's shoulders: a small V at the front of the neck, both ends falling down the back.
Find these points on the IMAGE, as [y, x] normalised to 0-1000 (y down from the top, x across from the left):
- left_shoulder: on the LEFT side of the image, the outer top of the wearer's shoulder, where the fabric bends over it and goes to the back.
- right_shoulder: the same on the RIGHT side of the image.
- v: the lowest point of the V the fabric makes at the front of the neck (the centre of the upper chest).
Estimate a shoulder from the drape's shape if needed. If the dupatta is not draped on shoulders (e.g. folded or laid flat), set worn to false and the points to null.`;

const HEM_PROMPT = `This is a product photo of a top (shirt, blouse, peplum top, kurti…) on an invisible wearer, seen from the front.
Trace the bottom edge of the FRONT of the garment: the outermost layer facing the camera.
Many tops show something BELOW the front's hem that is not the front: the back hanging lower (high-low hem), the back of a peplum, a lining, or the inside of the back seen under the front (often plainer, a slightly different shade, or the reverse side of the fabric). Do NOT follow those: follow the lower edge of the front itself.
If the front's hem is the lowest edge of the garment (an ordinary top), trace that.
- front_hem: 9 points along that edge, from the garment's left side to its right side, as [y, x] normalised to 0-1000 (y down from the top of the image, x across from the left).`;

/** Version of the hem answer: older ones (a yes/no that could miss a peplum's back) are asked again. */
const HEM_V = 2;

type Kind = "hijab" | "dupatta" | "hem";
const kindOf = (v: FormDataEntryValue | null): Kind => (v === "dupatta" ? "dupatta" : v === "hem" ? "hem" : "hijab");

type HemPoints = { front_hem?: unknown };
/** Gemini's front hem → a HemFit (or "ordinary hem", saved so it isn't asked again). */
function toHem(j: HemPoints, path: string): HemFit {
  const pts = (Array.isArray(j.front_hem) ? j.front_hem : [])
    .filter((v): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && n >= 0 && n <= 1000))
    .map(([y, x]) => [x / 1000, y / 1000] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  // a usable line: several points, spread across the garment
  // (whether anything hangs below it is measured on the picture by the app, not guessed here)
  if (pts.length < 3 || pts[pts.length - 1][0] - pts[0][0] < 0.2) return { path, kind: "hem", v: HEM_V, none: true };
  return { path, kind: "hem", v: HEM_V, front: pts };
}

async function askHem(base64: string, mimeType: string, userId: string): Promise<HemPoints> {
  const res = await generate({
    model: VISION_MODEL,
    contents: [{ role: "user", parts: [{ inlineData: { data: base64, mimeType } }, { text: HEM_PROMPT }] }],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: { front_hem: { type: Type.ARRAY, items: { type: Type.ARRAY, items: { type: Type.NUMBER } } } },
        required: ["front_hem"],
      },
    },
  }, "LOW");
  await recordUsage(userId, "landmarks", visionCallCost(res.usageMetadata));
  return JSON.parse(res.text ?? "{}");
}

/** Points for one picture, of either kind. */
async function findPoints(base64: string, mimeType: string, userId: string, kind: Kind, path: string): Promise<HijabFit | HemFit | null> {
  if (kind === "hem") return toHem(await askHem(base64, mimeType, userId), path);
  return toFit(await ask(base64, mimeType, userId, kind), path, kind);
}

const point = { type: Type.ARRAY, items: { type: Type.NUMBER }, nullable: true };

type Points = { worn?: boolean; left_shoulder?: unknown; right_shoulder?: unknown; chin?: unknown; crown?: unknown; v?: unknown };

/** Gemini's [y, x] (0-1000) points → a HijabFit ([x, y] as fractions), or null if unusable. */
function toFit(j: Points, path: string, kind: "hijab" | "dupatta"): HijabFit | null {
  const pt = (v: unknown): [number, number] | null =>
    Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && n >= 0 && n <= 1000) ? [v[1] / 1000, v[0] / 1000] : null;
  let ls = pt(j.left_shoulder), rs = pt(j.right_shoulder);
  if (!j.worn || !ls || !rs) return null;
  if (ls[0] > rs[0]) [ls, rs] = [rs, ls];
  if (kind === "dupatta") return { path, kind, ls, rs, v: pt(j.v) };
  return { path, ls, rs, chin: pt(j.chin), crown: pt(j.crown) };
}

async function ask(base64: string, mimeType: string, userId: string, kind: "hijab" | "dupatta"): Promise<Points> {
  const res = await generate({
    model: VISION_MODEL,
    contents: [{ role: "user", parts: [{ inlineData: { data: base64, mimeType } }, { text: kind === "dupatta" ? DUPATTA_PROMPT : PROMPT }] }],
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: kind === "dupatta"
          ? { worn: { type: Type.BOOLEAN }, left_shoulder: point, right_shoulder: point, v: point }
          : { worn: { type: Type.BOOLEAN }, left_shoulder: point, right_shoulder: point, chin: point, crown: point },
        required: ["worn"],
      },
    },
  }, "LOW");
  await recordUsage(userId, "landmarks", visionCallCost(res.usageMetadata));
  return JSON.parse(res.text ?? "{}");
}

/**
 * Two ways in:
 *  - item_id + path: a hijab in someone's closet (yours, a friend's, your partner's). Its points
 *    are found once and saved with the item, so everyone who can see it reuses them for free.
 *  - image: a picture that isn't saved anywhere yet (Try it on). Points are just returned.
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return json({ error: "Bad request" }, 400);
  const itemId = String(form.get("item_id") ?? "");
  const kind = kindOf(form.get("kind"));

  if (itemId) {
    const path = String(form.get("path") ?? "");
    const user = await requestUser(req);
    if (!user) return json({ error: "Sign in first." }, 401);
    // read the item as this person: if they're not allowed to see it, it isn't found
    const token = req.headers.get("authorization")!.replace(/^Bearer\s+/i, "");
    const asThem = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { headers: { authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    const { data: item } = await asThem.from("items")
      .select("id, fit, image_path, original_path, studio_path, back_path, back_original_path").eq("id", itemId).maybeSingle();
    if (!item) return json({ error: "Not found" }, 404);
    const paths = [item.image_path, item.original_path, item.studio_path, item.back_path, item.back_original_path].filter(Boolean);
    if (!paths.includes(path)) return json({ error: "Bad request" }, 400);
    const saved = item.fit as HijabFit | HemFit | null;
    const current = saved && saved.path === path && (saved.kind ?? "hijab") === kind && (kind !== "hem" || (saved as HemFit).v === HEM_V);
    if (current) return json({ fit: saved.none ? null : saved }); // already known: free

    const g = await guard(req, 0.01);
    if ("error" in g) return g.error;
    try {
      const blob = await readPhoto(path);
      if (!blob) return json({ error: "Couldn't open the picture." }, 404);
      if (blob.size > 6_000_000) return json({ error: "Picture too large." }, 400);
      const found = await findPoints(Buffer.from(await blob.arrayBuffer()).toString("base64"), blob.type || "image/png", g.user.id, kind, path);
      // saved by the server (only this one column), whoever's closet it is
      // (a dupatta that isn't worn, or a top with an ordinary hem, is remembered too, so it isn't checked again)
      const keep = found ?? (kind === "dupatta" ? ({ path, kind, none: true } as unknown as HijabFit) : null);
      const fit = found && "none" in found && found.none ? null : found;
      if (keep) {
        const { error: saveErr } = await admin().from("items").update({ fit: keep }).eq("id", itemId);
        if (saveErr) console.error("Shoulder points not saved:", saveErr.message); // still returned, used this time
      }
      return json({ fit });
    } catch (err) {
      console.error(err);
      return json({ error: friendlyGeminiError(err) }, 502);
    }
  }

  const g = await guard(req, 0.01);
  if ("error" in g) return g.error;
  try {
    const image = form.get("image");
    if (!(image instanceof Blob)) return json({ error: "No image sent." }, 400);
    if (image.size > 4_000_000) return json({ error: "Image is too large." }, 400);
    const found = await findPoints(Buffer.from(await image.arrayBuffer()).toString("base64"), image.type || "image/png", g.user.id, kind, String(form.get("path") ?? ""));
    return json({ fit: found && "none" in found && found.none ? null : found });
  } catch (err) {
    console.error(err);
    return json({ error: friendlyGeminiError(err) }, 502);
  }
}
