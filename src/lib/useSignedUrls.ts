"use client";

import { useEffect, useState } from "react";
import { signedUrls } from "./supabase";
import { STALE } from "./photos";

export function useSignedUrls(paths: (string | null | undefined)[]) {
  const key = paths.filter(Boolean).sort().join("|");
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [fresh, setFresh] = useState(0);
  // a picture failed to load with an old link: get fresh links for the ones on this page
  useEffect(() => {
    const again = (e: Event) => {
      const p = (e as CustomEvent<string>).detail;
      if (!p || key.split("|").includes(p)) setFresh((n) => n + 1);
    };
    window.addEventListener(STALE, again);
    return () => window.removeEventListener(STALE, again);
  }, [key]);
  useEffect(() => {
    let alive = true;
    const list = key ? key.split("|") : [];
    if (!list.length) return;
    signedUrls(list).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })));
    return () => { alive = false; };
  }, [key, fresh]);
  return urls;
}
