"use client";

export type Detection = { label: string; score: number; box: { xmin: number; ymin: number; xmax: number; ymax: number } };
export type AlphaResult = { width: number; height: number; alpha: Uint8Array };
export type SegMask = { label: string | null; width: number; height: number; mask: Uint8Array };
export type ModelProgress = { model: string; progress: number; ready?: boolean };

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const listeners = new Set<(p: ModelProgress) => void>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg?.type === "progress") {
        listeners.forEach((l) => l(msg));
        return;
      }
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
    };
    worker.onerror = (e) => {
      const err = new HelperCrash("The AI helper ran out of memory. Reload the page and try again.");
      pending.forEach((p) => p.reject(err));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

class HelperCrash extends Error {}

function send<T>(type: string, payload: any): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, type, payload });
  });
}

/** Run a request; if the helper crashed (usually out of memory), start a fresh one and try once more. */
async function call<T>(type: string, payload: any, retry = true): Promise<T> {
  try {
    return await send<T>(type, payload);
  } catch (err) {
    if (!(err instanceof HelperCrash) || !retry) throw err;
    await new Promise((r) => setTimeout(r, 1200)); // let the browser free the crashed helper's memory
    return send<T>(type, payload);
  }
}

export const onModelProgress = (fn: (p: ModelProgress) => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

export const vision = {
  // No retry for the detector: if it crashes, the app switches method instead.
  detect: (blob: Blob, labels: string[], threshold: number, variant: string) =>
    call<Detection[]>("detect", { blob, labels, threshold, variant }, false),
  removeBg: (blob: Blob) => call<AlphaResult>("removeBg", { blob }),
  segment: (blob: Blob) => call<SegMask[]>("segment", { blob }),
  classify: (blob: Blob, labels: string[]) => call<{ label: string; score: number }[]>("classify", { blob, labels }),
};
