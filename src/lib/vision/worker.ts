/// <reference lib="webworker" />
// Runs the AI models off the main thread so the page stays responsive.
// transformers.js is loaded from a CDN at runtime (keeps the app bundle small).

import type * as TF from "@huggingface/transformers";
import { MODELS, TRANSFORMERS_CDN } from "../constants";

type Lib = typeof TF;
type Req = { id: number; type: "detect" | "removeBg" | "segment" | "warmup"; payload: any };

const importUrl = new Function("u", "return import(u)") as (u: string) => Promise<Lib>;

let libPromise: Promise<Lib> | null = null;
function lib() {
  if (!libPromise) {
    libPromise = importUrl(TRANSFORMERS_CDN).then((tf) => {
      tf.env.allowLocalModels = false;
      return tf;
    });
  }
  return libPromise;
}

const pipes = new Map<string, Promise<any>>();

function progress(model: string) {
  return (info: any) => {
    if (info?.status === "progress_total") {
      (self as any).postMessage({ type: "progress", model, progress: info.progress, loaded: info.loaded, total: info.total });
    } else if (info?.status === "ready") {
      (self as any).postMessage({ type: "progress", model, progress: 100, ready: true });
    }
  };
}

async function getPipe(task: string, model: string) {
  const key = `${task}:${model}`;
  if (!pipes.has(key)) {
    const p = (async () => {
      const tf = await lib();
      try {
        return await tf.pipeline(task as any, model, {
          device: "wasm",
          dtype: "q8",
          progress_callback: progress(model),
        } as any);
      } catch (err) {
        console.warn(`q8 weights failed for ${model}, falling back to fp32`, err);
        return await tf.pipeline(task as any, model, {
          device: "wasm",
          dtype: "fp32",
          progress_callback: progress(model),
        } as any);
      }
    })();
    pipes.set(key, p);
    p.catch(() => pipes.delete(key));
  }
  return pipes.get(key)!;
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

async function handle(req: Req) {
  switch (req.type) {
    case "warmup": {
      const which: string[] = req.payload?.models ?? [];
      for (const m of which) {
        if (m === "detector") await getPipe("zero-shot-object-detection", MODELS.detector);
        if (m === "background") await getPipe("background-removal", MODELS.background);
        if (m === "clothes") await getPipe("image-segmentation", MODELS.clothes);
      }
      return { result: true };
    }
    case "detect": {
      const { blob, labels, threshold } = req.payload as { blob: Blob; labels: string[]; threshold: number };
      const det = await getPipe("zero-shot-object-detection", MODELS.detector);
      const img = await toImage(blob);
      const out = await det(img, labels, { threshold, percentage: false });
      return { result: out };
    }
    case "removeBg": {
      const { blob } = req.payload as { blob: Blob };
      const seg = await getPipe("background-removal", MODELS.background);
      const img = await toImage(blob);
      const out: TF.RawImage = await seg(img);
      const alpha = alphaOf(out);
      return { result: { width: out.width, height: out.height, alpha }, transfer: [alpha.buffer] };
    }
    case "segment": {
      const { blob } = req.payload as { blob: Blob };
      const seg = await getPipe("image-segmentation", MODELS.clothes);
      const img = await toImage(blob);
      const out: TF.ImageSegmentationOutput = await seg(img);
      const masks = out.map((s) => ({
        label: s.label,
        width: s.mask.width,
        height: s.mask.height,
        mask: alphaOf(s.mask),
      }));
      return { result: masks, transfer: masks.map((m) => m.mask.buffer) };
    }
  }
}

self.onmessage = async (e: MessageEvent<Req>) => {
  const req = e.data;
  try {
    const res = await handle(req);
    (self as any).postMessage({ id: req.id, ok: true, result: res?.result }, res && "transfer" in res ? res.transfer : []);
  } catch (err: any) {
    (self as any).postMessage({ id: req.id, ok: false, error: err?.message ?? String(err) });
  }
};
