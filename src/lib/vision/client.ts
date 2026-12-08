"use client";

export type Detection = { label: string; score: number; box: { xmin: number; ymin: number; xmax: number; ymax: number } };
export type AlphaResult = { width: number; height: number; alpha: Uint8Array };
export type SegMask = { label: string | null; width: number; height: number; mask: Uint8Array };
export type ModelProgress = { model: string; progress: number; ready?: boolean };

class HelperCrash extends Error {}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const listeners = new Set<(p: ModelProgress) => void>();

/** Throw the helper away (and with it any stuck AI runtime state). The next request starts a fresh one. */
function restart() {
  worker?.terminate();
  worker = null;
  pending.forEach((p) => p.reject(new HelperCrash("The AI helper was restarted.")));
  pending.clear();
}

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
    worker.onerror = () => {
      const err = new HelperCrash("The AI helper ran out of memory. Reload the page and try again.");
      pending.forEach((p) => p.reject(err));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

function send<T>(type: string, payload: any): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, type, payload });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const badKey = (type: string, v: string) => `hangtag.bad.v2.${type}.${v}`;
const isBad = (type: string, v: string) => { try { return localStorage.getItem(badKey(type, v)) === "1"; } catch { return false; } };
const markBad = (type: string, v: string) => { try { localStorage.setItem(badKey(type, v), "1"); } catch {} };

/**
 * Run a request, trying weight variants in order. After any failure the helper is
 * restarted; variants that fail with a model error are remembered as unusable on this device.
 */
async function run<T>(type: string, payload: any, variants: string[]): Promise<T> {
  const usable = variants.filter((v) => !isBad(type, v));
  const order = usable.length ? usable : variants.slice(-1);
  let last: unknown;
  for (const variant of order) {
    try {
      return await send<T>(type, { ...payload, variant });
    } catch (err) {
      last = err;
      console.warn(`${type} (${variant}) failed`, err);
      restart();
      if (err instanceof HelperCrash) await sleep(1200); // let the browser free the crashed helper's memory
      else markBad(type, variant);
    }
  }
  throw last;
}

export const onModelProgress = (fn: (p: ModelProgress) => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

export const vision = {
  detect: (blob: Blob, threshold: number, variant: string) => run<Detection[]>("detect", { blob, threshold }, [variant]),
  removeBg: (blob: Blob) => run<AlphaResult>("removeBg", { blob }, ["q8", "fp32"]),
  segment: (blob: Blob) => run<SegMask[]>("segment", { blob }, ["q8", "fp32"]),
  classify: (blob: Blob, labels: string[]) => run<{ label: string; score: number }[]>("classify", { blob, labels }, ["q8"]),
};
