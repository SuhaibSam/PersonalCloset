import { InferenceClient } from "@huggingface/inference";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/env";

export const runtime = "nodejs";
export const maxDuration = 60;

const PROMPT =
  "Turn this into a professional e-commerce flat-lay product photo of the same garment: " +
  "laid perfectly flat, smooth and wrinkle-free, symmetrical, neatly folded sleeves if any, " +
  "centered on a plain pure white background, soft even studio lighting, no person, no hanger. " +
  "Keep the exact same garment: same colors, fabric, pattern, prints, logos, buttons and details.";

export async function GET() {
  return Response.json({ enabled: Boolean(process.env.HF_TOKEN) });
}

export async function POST(req: Request) {
  const token = process.env.HF_TOKEN;
  if (!token) {
    return Response.json({ error: "Studio look isn't set up. Add HF_TOKEN in your Vercel environment variables." }, { status: 501 });
  }

  // Only signed-in users of this app may use your Hugging Face credits.
  const auth = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const url = SUPABASE_URL, key = SUPABASE_KEY;
  if (!auth || !url || !key) return Response.json({ error: "Sign in first." }, { status: 401 });
  const { data, error } = await createClient(url, key).auth.getUser(auth);
  if (error || !data.user) return Response.json({ error: "Sign in first." }, { status: 401 });

  const form = await req.formData();
  const image = form.get("image");
  if (!(image instanceof Blob)) return Response.json({ error: "No image sent." }, { status: 400 });
  if (image.size > 4_000_000) return Response.json({ error: "Image is too large." }, { status: 413 });

  try {
    const client = new InferenceClient(token);
    const out = await client.imageToImage({
      provider: (process.env.HF_STUDIO_PROVIDER || "auto") as any,
      model: process.env.HF_STUDIO_MODEL || "black-forest-labs/FLUX.1-Kontext-dev",
      inputs: image,
      parameters: { prompt: PROMPT },
    });
    return new Response(out, { headers: { "content-type": out.type || "image/png", "cache-control": "no-store" } });
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    const credits = /credit|quota|payment|402|limit/i.test(msg);
    return Response.json(
      { error: credits ? "Your Hugging Face free credits for this month are used up." : `The AI service failed: ${msg.slice(0, 200)}` },
      { status: 502 },
    );
  }
}
