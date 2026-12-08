/// <reference lib="webworker" />
// Runs the AI models off the main thread so the page stays responsive.
// transformers.js is loaded from a CDN at runtime (keeps the app bundle small).

import type * as TF from "@huggingface/transformers";
import { MODELS, TRANSFORMERS_CDN } from "../constants";

type Lib = typeof TF;
type Req = { id: number; type: "detect" | "removeBg" | "segment" | "classify"; payload: any };

const importUrl = new Function("u", "return import(u)") as (u: string) => Promise<Lib>;

let libPromise: Promise<Lib> | null = null;
function lib() {
  if (!libPromise) {
    libPromise = importUrl(TRANSFORMERS_CDN).then((tf) => {
      tf.env.allowLocalModels = false;
      return tf;
    });
    libPromise.catch(() => { libPromise = null; });
  }
  return libPromise;
}

// Weight variants to try, in order. Some compressed (q8) models use operations
// a given device's runtime can't execute; then we fall back to full precision.
// The detector's variant is chosen by the app (see detectorMode in process.ts).
const LADDER: Record<string, string[]> = {
  [MODELS.detector]: ["q8"],
  [MODELS.background]: ["q8", "fp32"],
  [MODELS.clothes]: ["q8", "fp32"],
  [MODELS.classifier]: ["q8"],
};

const pipes = new Map<string, Promise<any>>();

function progress(model: string) {
  return (info: any) => {
    if (info?.status === "progress_total") {
      (self as any).postMessage({ type: "progress", model, progress: info.progress });
    } else if (info?.status === "ready") {
      (self as any).postMessage({ type: "progress", model, progress: 100, ready: true });
    }
  };
}

// A variant is "dtype" (runs on the CPU via WebAssembly) or "gpu:dtype" (runs on the graphics chip via WebGPU).
function getPipe(task: string, model: string, variant: string) {
  const key = `${task}:${model}:${variant}`;
  const [device, dtype] = variant.startsWith("gpu:") ? ["webgpu", variant.slice(4)] : ["wasm", variant];
  if (!pipes.has(key)) {
    const p = lib().then((tf) =>
      tf.pipeline(task as any, model, { device, dtype, progress_callback: progress(model) } as any),
    );
    pipes.set(key, p);
    p.catch(() => pipes.delete(key));
  }
  return pipes.get(key)!;
}

/** Run `fn` with the model, stepping down the weight ladder if a variant fails to load or run. */
async function withModel<T>(task: string, model: string, fn: (pipe: any) => Promise<T>, ladder?: string[]): Promise<T> {
  let last: unknown;
  for (const dtype of ladder ?? LADDER[model] ?? ["q8"]) {
    const key = `${task}:${model}:${dtype}`;
    try {
      return await fn(await getPipe(task, model, dtype));
    } catch (err) {
      console.warn(`${model} (${dtype}) failed`, err);
      last = err;
      const p = pipes.get(key);
      pipes.delete(key);
      p?.then((pp) => pp?.dispose?.()).catch(() => {});
    }
  }
  throw last;
}

async function toImage(blob: Blob) {
  const tf = await lib();
  return tf.RawImage.fromBlob(blob);
}

/** Pull the alpha channel out of an RGBA RawImage (or use a 1-channel mask as is). */
function alphaOf(img: TF.RawImage): Uint8Array {
  const { data, width, height, channels } = img;
  if (channels === 1) return new Uint8Array(data);
  const out = new Uint8Array(width * height);
  for (let i = 0, j = channels - 1; i < out.length; i++, j += channels) out[i] = data[j];
  return out;
}

async function handle(req: Req): Promise<{ result: any; transfer?: Transferable[] }> {
  switch (req.type) {
    case "detect": {
      const { blob, labels, threshold, variant } = req.payload as { blob: Blob; labels: string[]; threshold: number; variant: string };
      const img = await toImage(blob);
      const out = await withModel("zero-shot-object-detection", MODELS.detector, (det) =>
        det(img, labels, { threshold, percentage: false }), [variant],
      );
      return { result: out };
    }
    case "classify": {
      const { blob, labels } = req.payload as { blob: Blob; labels: string[] };
      const img = await toImage(blob);
      const out = await withModel("zero-shot-image-classification", MODELS.classifier, (clf) =>
        clf(img, labels, { hypothesis_template: "a photo of a {}" }),
      );
      return { result: out };
    }
    case "removeBg": {
      const { blob } = req.payload as { blob: Blob };
      const img = await toImage(blob);
      const out: TF.RawImage = await withModel("background-removal", MODELS.background, (seg) => seg(img));
      const alpha = alphaOf(out);
      return { result: { width: out.width, height: out.height, alpha }, transfer: [alpha.buffer] };
    }
    case "segment": {
      const { blob } = req.payload as { blob: Blob };
      const img = await toImage(blob);
      const out: TF.ImageSegmentationOutput = await withModel("image-segmentation", MODELS.clothes, (seg) => seg(img));
      const masks = out.map((s) => ({ label: s.label, width: s.mask.width, height: s.mask.height, mask: alphaOf(s.mask) }));
      return { result: masks, transfer: masks.map((m) => m.mask.buffer) };
    }
  }
}

self.onmessage = async (e: MessageEvent<Req>) => {
  const req = e.data;
  try {
    const res = await handle(req);
    (self as any).postMessage({ id: req.id, ok: true, result: res.result }, res.transfer ?? []);
  } catch (err: any) {
    (self as any).postMessage({ id: req.id, ok: false, error: err?.message ?? String(err) });
  }
};
