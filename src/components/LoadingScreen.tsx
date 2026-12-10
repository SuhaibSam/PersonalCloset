"use client";

import { useEffect, useState } from "react";

/**
 * Opening animation (≈1.7 s, plays once per app launch):
 * a hanger rises from the bottom, a shirt or dress drops from the top onto it,
 * a hangtag clips on, and "HangTag" appears. Pure SVG + CSS. Respects "reduce motion".
 */

export const INTRO_MS = 1700;
let introStart = 0; // when the intro began (shared, so it doesn't restart between pages)

const elapsed = () => (introStart ? performance.now() - introStart : 0);
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** True once the intro has finished playing (so the app can wait for it on launch). */
export function useIntroDone() {
  const [done, setDone] = useState(() => typeof window !== "undefined" && introStart > 0 && elapsed() >= INTRO_MS);
  useEffect(() => {
    if (!introStart) introStart = performance.now();
    const left = reduced() ? 0 : INTRO_MS - elapsed();
    if (left <= 0) { setDone(true); return; }
    const t = setTimeout(() => setDone(true), left);
    return () => clearTimeout(t);
  }, []);
  return done;
}

export function LoadingScreen({ label = "Opening your closet…" }: { label?: string }) {
  // Continue the animation where it was if this screen is shown again during the same launch.
  const [offset] = useState(() => (typeof window !== "undefined" ? Math.min(elapsed(), INTRO_MS) : 0));
  const [dress, setDress] = useState(false);
  useEffect(() => {
    if (!introStart) introStart = performance.now();
    // alternate shirt / dress between launches (the piece is still off-screen when this runs)
    try {
      const d = localStorage.getItem("hg-intro") === "shirt";
      if (offset === 0) localStorage.setItem("hg-intro", d ? "dress" : "shirt");
      setDress(d);
    } catch { /* storage unavailable: always the shirt */ }
  }, [offset]);

  return (
    <div className="hg-intro grid min-h-dvh place-items-center overflow-hidden px-6" role="status" aria-label={label} style={{ "--t": `-${offset}ms` } as React.CSSProperties}>
      <style>{CSS}</style>
      <div className="flex flex-col items-center">
        <svg viewBox="0 0 200 230" className="h-60 w-52 overflow-visible" aria-hidden="true">
          <g className="hg-settle">
            {/* hanger (rises from the bottom) */}
            <g className="hg-hanger">
              <path d="M93 22 a7 7 0 1 1 7 7 v11" fill="none" stroke="var(--color-ink)" strokeWidth="3.5" strokeLinecap="round" />
              {/* sized to sit inside the garment's shoulders */}
              <path d={dress ? "M100 40 L80 58 Q76 62 82 62 L118 62 Q124 62 120 58 Z" : "M100 40 L64 62 Q59 66 66 66 L134 66 Q141 66 136 62 Z"} fill="none" stroke="var(--color-ink)" strokeWidth="3.5" strokeLinejoin="round" />
            </g>

            {/* garment (drops from the top, over the hanger) */}
            <g className="hg-drop">
              {dress ? (
                <g>
                  <path d="M80 48 L88 46 Q100 60 112 46 L120 48 L128 58 L122 104 Q148 156 162 206 Q100 216 38 206 Q52 156 78 104 L72 58 Z" fill="#d93a72" stroke="#a82555" strokeWidth="2" strokeLinejoin="round" />
                  <path d="M78 104 Q100 113 122 104" fill="none" stroke="#a82555" strokeWidth="2" />
                  <path d="M93 126 Q87 166 77 204 M107 126 Q113 166 123 204" fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="2" />
                </g>
              ) : (
                <g>
                  <path d="M86 48 L114 48 L150 60 Q164 66 166 112 L170 172 L152 175 L145 106 L144 190 Q100 196 56 190 L55 106 L48 175 L30 172 L34 112 Q36 66 50 60 Z" fill="#2e46d1" stroke="#1f33a3" strokeWidth="2" strokeLinejoin="round" />
                  {/* collar */}
                  <path d="M86 48 L100 66 L92 72 L80 54 Z M114 48 L100 66 L108 72 L120 54 Z" fill="#3d56e0" stroke="#1f33a3" strokeWidth="2" strokeLinejoin="round" />
                  <path d="M100 66 V188" stroke="#1f33a3" strokeWidth="2" />
                  {[84, 106, 128, 150, 172].map((y) => <circle key={y} cx="104" cy={y} r="2" fill="#e3e7fb" />)}
                  <path d="M60 90 h22 v16 h-22 z" fill="none" stroke="#1f33a3" strokeWidth="1.6" />
                </g>
              )}
            </g>

            {/* hangtag (clips on at the collar) */}
            <g className="hg-tag">
              <path d="M110 52 L132 78" stroke="#b99c5e" strokeWidth="1.6" />
              <path d="M126 78 L140 74 L146 102 L132 106 L122 88 Z" fill="#ead9b2" stroke="#b99c5e" strokeWidth="2" strokeLinejoin="round" />
              <circle cx="131" cy="83" r="2" fill="#b99c5e" />
            </g>
          </g>
        </svg>

        <p className="hg-name font-display text-3xl font-extrabold tracking-tight">HangTag</p>
        <p className="hg-label mt-1 text-sm text-mute">{label}</p>
      </div>
    </div>
  );
}

const CSS = `
.hg-intro svg * { transform-box: view-box; }
.hg-intro .hg-hanger, .hg-intro .hg-drop, .hg-intro .hg-settle, .hg-intro .hg-tag, .hg-intro .hg-name, .hg-intro .hg-label {
  animation-fill-mode: both; animation-iteration-count: 1;
}
.hg-hanger { animation: hg-rise 560ms cubic-bezier(.2,.8,.2,1) calc(var(--t) + 0ms); }
.hg-drop   { transform-origin: 100px 46px; animation: hg-fall 780ms linear calc(var(--t) + 380ms); }
.hg-settle { transform-origin: 100px 22px; animation: hg-settle 640ms ease-out calc(var(--t) + 940ms); }
.hg-tag    { transform-origin: 110px 52px; animation: hg-clip 520ms cubic-bezier(.3,1.5,.5,1) calc(var(--t) + 1120ms); }
.hg-name   { animation: hg-up 420ms ease-out calc(var(--t) + 1280ms); }
.hg-label  { animation: hg-fade 400ms ease-out calc(var(--t) + 2400ms); }

@keyframes hg-rise   { from { transform: translateY(75vh); } to { transform: translateY(0); } }
@keyframes hg-fall {
  0%   { transform: translateY(-80vh); animation-timing-function: cubic-bezier(.5,0,.75,0); }
  72%  { transform: translateY(0); animation-timing-function: ease-out; }
  84%  { transform: translateY(3px) scaleY(0.96); animation-timing-function: ease-in-out; }
  100% { transform: none; }
}
@keyframes hg-settle { 0% { transform: rotate(0); } 30% { transform: rotate(4deg); } 65% { transform: rotate(-2deg); } 100% { transform: rotate(0); } }
@keyframes hg-clip   { 0% { opacity: 0; transform: scale(0.2) rotate(-50deg); } 60% { opacity: 1; transform: scale(1.05) rotate(10deg); } 100% { opacity: 1; transform: none; } }
@keyframes hg-up     { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes hg-fade   { from { opacity: 0; } to { opacity: 1; } }

@media (prefers-reduced-motion: reduce) {
  .hg-intro * { animation: none !important; }
}
`;
