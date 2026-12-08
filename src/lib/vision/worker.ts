/// <reference lib="webworker" />
// Runs the AI models off the main thread so the page stays responsive.
// transformers.js is loaded from a CDN at runtime (keeps the app bundle small).
//
// Each request names the weight variant to use ("q8" = compressed, "fp32" = full).
// If a model fails, the app throws this helper away and starts a fresh one:
// after an error the AI runtime can stay stuck repeating it.

// Minimal types for the parts of transformers.js we use (the library itself loads from the CDN at runtime).
type RawImage = { data: Uint8Array | Uint8ClampedArray; width: number; height: number; channels: 1 | 2 | 3 | 4 };
type Lib = any;
import { MODELS, TRANSFORMERS_CDN } from "../constants";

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

function cached(key: string, make: () => Promise<any>) {
  if (!pipes.has(key)) {
    const p = make();
    pipes.set(key, p);
    p.catch(() => pipes.delete(key));
  }
  return pipes.get(key)!;
}

function getPipe(task: string, model: string, dtype: string) {
  return cached(`${task}:${model}:${dtype}`, () =>
    lib().then((tf) => tf.pipeline(task as any, model, { device: "wasm", dtype, progress_callback: progress(model) } as any)),
  );
}

/** Clothing detector (YOLOS fine-tuned on Fashionpedia). Its repo has no preprocessor file, so we build one. */
function getDetector(dtype: string) {
  return cached(`detector:${dtype}`, async () => {
    const tf = await lib();
    const model = await tf.AutoModelForObjectDetection.from_pretrained(MODELS.detector, {
      device: "wasm", dtype, progress_callback: progress(MODELS.detector),
    } as any);
    const image_processor = new tf.YolosImageProcessor({
      do_resize: true,
      size: { shortest_edge: 512, longest_edge: 864 },
      resample: 2,
      do_rescale: true,
      rescale_factor: 1 / 255,
      do_normalize: true,
      image_mean: [0.485, 0.456, 0.406],
      image_std: [0.229, 0.224, 0.225],
      do_pad: false,
    });
    const processor = new tf.Processor({}, { image_processor }, null);
    return new tf.ObjectDetectionPipeline({ task: "object-detection", model, processor });
  });
}

async function toImage(blob: Blob) {
  const tf = await lib();
  return tf.RawImage.fromBlob(blob);
}

/** Pull the alpha channel out of an RGBA RawImage (or use a 1-channel mask as is). */
function alphaOf(img: RawImage): Uint8Array {
  const { data, width, height, channels } = img;
  if (channels === 1) return new Uint8Array(data);
  const out = new Uint8Array(width * height);
  for (let i = 0, j = channels - 1; i < out.length; i++, j += channels) out[i] = data[j];
  return out;
}

async function handle(req: Req): Promise<{ result: any; transfer?: Transferable[] }> {
  const { variant = "q8" } = req.payload;
  switch (req.type) {
    case "detect": {
      const { blob, threshold } = req.payload as { blob: Blob; threshold: number };
      const det = await getDetector(variant);
      const out = await det(await toImage(blob), { threshold, percentage: false });
      return { result: out };
    }
    case "classify": {
      const { blob, labels } = req.payload as { blob: Blob; labels: string[] };
      const clf = await getPipe("zero-shot-image-classification", MODELS.classifier, variant);
      const out = await clf(await toImage(blob), labels, { hypothesis_template: "a photo of a {}" });
      return { result: out };
    }
    case "removeBg": {
      const { blob } = req.payload as { blob: Blob };
      const seg = await getPipe("background-removal", MODELS.background, variant);
      const out: RawImage = await seg(await toImage(blob));
      const alpha = alphaOf(out);
      return { result: { width: out.width, height: out.height, alpha }, transfer: [alpha.buffer] };
    }
    case "segment": {
      const { blob } = req.payload as { blob: Blob };
      const seg = await getPipe("image-segmentation", MODELS.clothes, variant);
      const out: { label: string | null; mask: RawImage }[] = await seg(await toImage(blob));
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
