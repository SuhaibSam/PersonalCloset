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
      const err = new Error(e.message || "The AI helper crashed. Try a smaller photo or reload the page.");
      pending.forEach((p) => p.reject(err));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

function call<T>(type: string, payload: any): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, type, payload });
  });
}

export const onModelProgress = (fn: (p: ModelProgress) => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

export const vision = {
  detect: (blob: Blob, labels: string[], threshold: number, dtype: "fp32" | "q8") =>
    call<Detection[]>("detect", { blob, labels, threshold, dtype }),
  removeBg: (blob: Blob) => call<AlphaResult>("removeBg", { blob }),
  segment: (blob: Blob) => call<SegMask[]>("segment", { blob }),
  classify: (blob: Blob, labels: string[]) => call<{ label: string; score: number }[]>("classify", { blob, labels }),
};
