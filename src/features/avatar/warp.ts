"use client";

import { useEffect, useState } from "react";
import type { Warp } from "./rules";

const cache = new Map<string, Promise<string | null>>();

/** The picture with its lower part widened (see Warp), as an object URL. Null while it's made. */
export function useWarped(url: string, warp?: Warp): string | null {
  const key = warp ? `${url}|${warp.from.toFixed(1)}|${warp.to.toFixed(1)}|${warp.sx.toFixed(3)}|${warp.cx.toFixed(1)}` : "";
  const [out, setOut] = useState<{ key: string; url: string | null }>({ key: "", url: null });
  useEffect(() => {
    if (!warp) return;
    let alive = true;
    if (!cache.has(key)) cache.set(key, make(url, warp).catch(() => null));
    cache.get(key)!.then((u) => { if (alive) setOut({ key, url: u ?? url }); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!warp) return url;
  return out.key === key ? out.url : null;
}

const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

async function make(url: string, w: Warp): Promise<string> {
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const W = bmp.width, H = bmp.height;
  const outW = Math.ceil(W * w.sx);
  const c = document.createElement("canvas");
  c.width = outW; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  const centre = w.cx * w.sx; // where column cx ends up
  const span = Math.max(1, w.to - w.from);
  for (let y = 0; y < H; y++) {
    const f = 1 + (w.sx - 1) * ease((y - w.from) / span);
    ctx.drawImage(bmp, 0, y, W, 1, centre - w.cx * f, y, W * f, 1);
  }
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
  if (!blob) throw new Error("warp failed");
  return URL.createObjectURL(blob);
}
