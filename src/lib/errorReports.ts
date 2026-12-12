"use client";

import { installedAppVersion } from "./appVersion";
import { isNativeApp } from "./native";
import { supabase } from "./supabase";

// Quiet error reports: when something breaks on someone's phone (a crash, an error, a photo
// that won't load), the details go to the site owner's dashboard (Me → Admin dashboard → Problems).
// Each kind of problem is sent once per visit, with a count; nothing is shown to the person.

type Kind = "crash" | "error" | "photo";
type Report = { kind: Kind; message: string; detail: string | null; where: string; page: string; count: number };

const MAX_PER_VISIT = 30;
/** The last page they were on before Send feedback (sent with it). */
export const LAST_PAGE = "hangtag-last-page";
const queue = new Map<string, Report>();
const sentKeys = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let installed = false;

// browser quirks, extensions and flaky connections: not HangTag's problems
const NOISE = /ResizeObserver loop|^Script error\.?$|chrome-extension:|moz-extension:|safari-extension:|AbortError|aborted|Load failed|Failed to fetch|NetworkError|network error|cancell?ed|Non-Error promise rejection|ChunkLoadError|Loading chunk \d+ failed/i;

/** What it's running on, for reports and feedback: "HangTag app 2.3 on Android". */
export function deviceInfo(): string {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iPod/i.test(ua) ? "iPhone" : /Mac OS/i.test(ua) ? "Mac" : /Windows/i.test(ua) ? "Windows" : "another device";
  const app = installedAppVersion();
  const where = isNativeApp() || app ? `HangTag app ${app ?? ""}`.trim()
    : /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "a browser";
  return `${where} on ${os}`;
}

/** Report a problem the app noticed itself. */
export function reportProblem(kind: Kind, message: string, detail?: string | null) {
  add({ kind, message, detail: detail ?? null, where: "" });
}

/** Catch errors nobody else caught. Call once, when the app starts. */
export function installErrorReports() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (e) => {
    if (e.target && e.target !== window) return; // a picture or script that didn't load: not an error in the code
    capture("error", e.error ?? e.message);
  });
  window.addEventListener("unhandledrejection", (e) => capture("error", e.reason));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
}

/** For error screens (React's error boundaries). */
export function reportCrash(err: unknown) { capture("crash", err); }

function capture(kind: Kind, err: unknown) {
  const message = err instanceof Error ? `${err.name}: ${err.message}` : typeof err === "string" ? err : (() => { try { return JSON.stringify(err); } catch { return String(err); } })();
  const stack = err instanceof Error ? err.stack ?? "" : "";
  if (!message || NOISE.test(message) || NOISE.test(stack.split("\n").slice(0, 3).join(" "))) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  add({ kind, message: message.slice(0, 500), detail: stack.slice(0, 4000) || null, where: firstFrame(stack) });
}

/** The first line of the stack that's HangTag's own code, without build hashes or line numbers. */
function firstFrame(stack: string) {
  for (const line of stack.split("\n").slice(1, 8)) {
    const m = line.match(/\/_next\/static\/chunks\/([^?:\s)]+)/) ?? line.match(/(src\/[^?:\s)]+)/);
    if (m) return m[1].replace(/[-.][0-9a-z]{8,}(?=\.js)/gi, "");
  }
  return "";
}

function add(r: Omit<Report, "page" | "count">) {
  const key = `${r.kind}|${r.message}|${r.where}`;
  const queued = queue.get(key);
  if (queued) { queued.count++; return; }
  if (sentKeys.has(key) || sentKeys.size + queue.size >= MAX_PER_VISIT) return;
  queue.set(key, { ...r, page: location.pathname.slice(0, 300), count: 1 });
  if (!timer) timer = setTimeout(flush, 4000);
}

async function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!queue.size) return;
  const reports = [...queue.entries()].slice(0, 10);
  for (const [k] of reports) { queue.delete(k); sentKeys.add(k); }
  try {
    const { data } = await supabase().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch("/api/report", {
      method: "POST", keepalive: true,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ app: deviceInfo(), reports: reports.map(([, r]) => r) }),
    });
  } catch { /* a report that can't be sent isn't worth bothering anyone about */ }
  if (queue.size) timer = setTimeout(flush, 4000);
}
