// App speed report: how fast pages load, measured on people's own phones (Core Web Vitals).
// Only the page (without ids), the measurement and the kind of device are sent: no names.

export const METRICS = ["LCP", "INP", "CLS", "TTFB", "FCP"] as const;
export type MetricName = (typeof METRICS)[number];
export type Vital = { page: string; metric: MetricName; value: number; device: "phone" | "tablet" | "computer"; app: boolean };

/** Good / needs work / poor, by Google's thresholds (LCP, TTFB and FCP in ms). */
export const THRESHOLDS: Record<MetricName, [number, number]> = {
  LCP: [2500, 4000], INP: [200, 500], CLS: [0.1, 0.25], TTFB: [800, 1800], FCP: [1800, 3000],
};
export const rating = (m: MetricName, v: number) => (v <= THRESHOLDS[m][0] ? "good" : v <= THRESHOLDS[m][1] ? "needs work" : "poor");

/** "/item/3f2a…" → "/item/:id", "/u/sara" → "/u/:name": pages, never whose. */
export function pageName(path: string): string {
  const clean = path.split(/[?#]/)[0].toLowerCase();
  const parts = clean.split("/").filter(Boolean).slice(0, 4).map((p, i, all) => {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(p) || /^\d+$/.test(p) || p.length > 24) return ":id";
    if (i > 0 && ["u", "share"].includes(all[i - 1])) return ":name"; // profile and share links carry people's names
    return /^[a-z0-9-]+$/.test(p) ? p : ":id";
  });
  return ("/" + parts.join("/")).slice(0, 80);
}

/** Checks one measurement sent by a phone (the server uses this). */
export function validVital(v: unknown): Vital | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.page !== "string" || typeof o.metric !== "string" || typeof o.value !== "number" || typeof o.device !== "string") return null;
  if (!(METRICS as readonly string[]).includes(o.metric) || !["phone", "tablet", "computer"].includes(o.device)) return null;
  if (!Number.isFinite(o.value) || o.value < 0 || o.value > (o.metric === "CLS" ? 50 : 120_000)) return null;
  const page = pageName(o.page);
  return { page, metric: o.metric as MetricName, value: Math.round(o.value * 1000) / 1000, device: o.device as Vital["device"], app: o.app === true };
}

export function deviceKind(): Vital["device"] {
  if (typeof window === "undefined") return "computer";
  const touch = matchMedia("(pointer: coarse)").matches, w = Math.min(screen.width, screen.height);
  return touch && w < 600 ? "phone" : touch ? "tablet" : "computer";
}
