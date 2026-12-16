"use client";

import Link from "next/link";
import { useState } from "react";
import { wrappedYear } from "@/lib/wrapped";

/** On Today in December and January: "Your year in clothes is ready". Hidden once closed. */
export function WrappedCard({ uid }: { uid: string }) {
  const year = wrappedYear();
  const key = `hangtag-wrapped:${uid}:${year}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === "1"; } catch { return false; } });
  if (!year || hidden) return null;
  const close = () => { try { localStorage.setItem(key, "1"); } catch { /* no storage */ } setHidden(true); };
  return (
    <section className="mb-5 flex items-center gap-4 rounded-2xl bg-ink p-4 text-on-ink" aria-label="HangTag Wrapped">
      <svg viewBox="0 0 120 70" className="h-11 w-[4.75rem] shrink-0" aria-hidden="true">
        <path d="M8 35 30 8h82v54H30z" fill="var(--color-manila)" stroke="var(--color-manila-dark)" strokeWidth="3" />
        <circle cx="31" cy="35" r="6" fill="var(--color-manila-dark)" />
        <text x="72" y="44" textAnchor="middle" fontSize="24" fontWeight="800" fill="#1b2130" fontFamily="var(--font-display)">{year}</text>
      </svg>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Your {year} in clothes</p>
        <p className="text-sm opacity-80">Your most-worn pieces, top colours and style.</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Link href={`/wrapped?year=${year}`} className="btn btn-sm bg-manila text-on-manila hover:bg-paper hover:text-ink">See my Wrapped</Link>
          <button className="btn btn-on-ink btn-sm" onClick={close}>Not now</button>
        </div>
      </div>
    </section>
  );
}
