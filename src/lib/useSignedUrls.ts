"use client";

import { useEffect, useState } from "react";
import { signedUrls } from "./supabase";

export function useSignedUrls(paths: (string | null | undefined)[]) {
  const key = paths.filter(Boolean).sort().join("|");
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    const list = key ? key.split("|") : [];
    if (!list.length) return;
    signedUrls(list).then((u) => alive && setUrls((prev) => ({ ...prev, ...u })));
    return () => { alive = false; };
  }, [key]);
  return urls;
}
