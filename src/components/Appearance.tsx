"use client";

import { useEffect, useState } from "react";
import { getTheme, setTheme, type Theme } from "@/lib/theme";

const OPTIONS: [Theme, string][] = [["light", "Light"], ["dark", "Dark"], ["system", "Match phone"]];

/** Me → Appearance: light, dark, or follow the phone. Saved on this device. */
export function Appearance() {
  const [theme, setNow] = useState<Theme>("light");
  useEffect(() => setNow(getTheme()), []);

  return (
    <section className="mt-4 rounded-2xl bg-paper p-4">
      <p className="font-semibold">Appearance</p>
      <p className="mb-3 text-sm text-mute">Photos and outfit boards stay on white so colours look true.</p>
      <div role="radiogroup" aria-label="Appearance" className="grid grid-cols-3 rounded-full bg-chalk p-1">
        {OPTIONS.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={theme === v} onClick={() => { setTheme(v); setNow(v); }}
            className={`rounded-full px-2 py-2 text-sm font-semibold transition-colors ${theme === v ? "bg-ink text-on-ink" : "text-mute hover:text-ink"}`}>{label}</button>
        ))}
      </div>
    </section>
  );
}
