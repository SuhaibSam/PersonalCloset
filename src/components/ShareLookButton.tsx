"use client";

import { useState } from "react";
import { outfitPicture, sharePicture } from "@/lib/shareOutfit";
import { tell } from "./Ask";

/** Shares the outfit look found inside `target` (its SVG) as a picture. */
export function ShareLookButton({ target, title, subtitle, className = "btn btn-ghost !py-1.5 text-sm" }: {
  target: React.RefObject<HTMLElement | null>; title: string; subtitle?: string; className?: string;
}) {
  const [busy, setBusy] = useState(false);
  async function go() {
    const svg = target.current?.querySelector("svg");
    if (!svg) return;
    setBusy(true);
    try { await sharePicture(await outfitPicture(svg, title, subtitle), title); }
    catch (e) { void tell(`Couldn't make the picture: ${(e as Error).message}`); }
    finally { setBusy(false); }
  }
  return <button className={className} onClick={go} disabled={busy}>{busy ? "Making picture…" : "Share"}</button>;
}
