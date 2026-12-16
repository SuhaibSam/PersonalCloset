"use client";

import type { Speed } from "@/app/api/admin/route";
import { rating, THRESHOLDS, type MetricName } from "@/lib/vitals";

// Admin dashboard → App speed: how fast HangTag feels on people's phones over the last 7 days.
// Each number is what 3 in 4 visits beat (the 75th percentile), as Google measures it.

const ABOUT: Record<MetricName, { name: string; what: string }> = {
  LCP: { name: "Page shows", what: "Time until the main thing on the page is visible" },
  INP: { name: "Taps respond", what: "Time from a tap to the screen changing" },
  CLS: { name: "Layout jumps", what: "How much things move while loading" },
  FCP: { name: "First paint", what: "Time until anything shows" },
  TTFB: { name: "Server answers", what: "Time until the server starts sending the page" },
};
const show = (m: MetricName, v: number) => (m === "CLS" ? v.toFixed(2) : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const TONE = { good: "bg-ok", "needs work": "bg-manila-dark", poor: "bg-err" } as const;

export function SpeedReport({ speed }: { speed: Speed | null }) {
  if (!speed) return <p className="mt-3 text-sm text-mute">Not available. Run bin_storage_selfies_speed.sql in Supabase.</p>;
  const overall = (["LCP", "INP", "CLS", "FCP", "TTFB"] as MetricName[])
    .map((m) => ({ m, row: speed.overall.find((o) => o.metric === m) }))
    .filter((x) => x.row);
  if (!overall.length) return <p className="mt-3 text-sm text-mute">No measurements yet. They come in as people use the app.</p>;
  const slow = speed.pages.filter((p) => rating(p.metric as MetricName, p.p75) !== "good").slice(0, 5);
  return (
    <>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {overall.map(({ m, row }) => {
          const r = rating(m, row!.p75);
          return (
            <li key={m} className="flex items-center gap-3 rounded-xl bg-chalk/60 px-3 py-2.5">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE[r]}`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{ABOUT[m].name}</span>
                <span className="block text-xs text-mute">{ABOUT[m].what}. Good is under {show(m, THRESHOLDS[m][0])}.</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-semibold tabular-nums">{show(m, row!.p75)}</span>
                <span className="block text-xs text-mute">{r}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {slow.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-semibold">Slowest pages</h3>
          <ul className="mt-1 divide-y divide-line/70 text-sm">
            {slow.map((p) => (
              <li key={`${p.page}${p.metric}`} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate font-mono text-xs">{p.page}</span>
                <span className="shrink-0 tabular-nums text-mute">{ABOUT[p.metric as MetricName]?.name ?? p.metric}: {show(p.metric as MetricName, p.p75)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {speed.phones.length > 1 && (
        <p className="mt-3 text-xs text-mute">
          Page shows, by device: {speed.phones.map((d) => `${d.device} ${show("LCP", d.p75)} (${d.n})`).join(", ")}.
        </p>
      )}
      <p className="mt-3 text-xs text-mute">From {(speed.overall.find((o) => o.metric === "LCP") ?? overall[0].row!).n} page loads in the last 7 days. Each number is what 3 in 4 visits beat.</p>
    </>
  );
}
