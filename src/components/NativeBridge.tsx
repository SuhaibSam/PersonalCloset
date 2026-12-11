"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { collectShare, isNativeApp } from "@/lib/native";
import { supabase } from "@/lib/supabase";

const SITE = "https://personalcloset.vercel.app";

/**
 * Only active inside the HangTag Android app: the back button, HangTag links opening in
 * the app, coming back from Google sign-in, and photos shared from other apps.
 */
export function NativeBridge() {
  const router = useRouter();

  useEffect(() => {
    if (!isNativeApp()) return;
    let alive = true;
    const handles: { remove: () => Promise<void> }[] = [];

    async function openUrl(url: string) {
      // back from Google sign-in (opened in Chrome): app.hangtag.twa://auth#access_token=…
      if (url.startsWith("app.hangtag.twa://auth")) {
        const { Browser } = await import("@capacitor/browser");
        Browser.close().catch(() => {});
        const u = new URL(url.replace("app.hangtag.twa://auth", "https://x/auth"));
        const hash = new URLSearchParams(u.hash.replace(/^#/, ""));
        const db = supabase();
        const code = u.searchParams.get("code");
        const access_token = hash.get("access_token"), refresh_token = hash.get("refresh_token");
        const { error } = code ? await db.auth.exchangeCodeForSession(code)
          : access_token && refresh_token ? await db.auth.setSession({ access_token, refresh_token })
          : { error: new Error(hash.get("error_description") ?? "Sign-in was cancelled.") };
        router.replace(error ? `/login?error=${encodeURIComponent(error.message)}` : "/closet");
        return;
      }
      // a HangTag link (invite, outfit…) opened from another app
      if (url.startsWith(SITE)) {
        const path = url.slice(SITE.length) || "/closet";
        // a server address (e.g. back from Google Drive): load it once, as a page. (The app's own
        // navigation would ask for it twice, and a one-time link only works the first time.)
        if (path.startsWith("/api/")) location.href = url;
        else router.push(path);
      }
    }

    async function onShare() {
      if (!(await collectShare())) return;
      // already on the share page: tell it; otherwise go there
      if (location.pathname === "/share") window.dispatchEvent(new Event("hangtag-shared"));
      else router.push("/share?native=1");
    }

    (async () => {
      const { App } = await import("@capacitor/app");
      const { HangTag } = await import("@/lib/native");
      if (!alive) return;
      handles.push(await App.addListener("appUrlOpen", ({ url }) => openUrl(url)));
      handles.push(await App.addListener("backButton", ({ canGoBack }) => {
        if (canGoBack) history.back(); else App.minimizeApp();
      }));
      handles.push(await HangTag.addListener("shared", onShare));
      const launch = await App.getLaunchUrl();
      if (launch?.url) openUrl(launch.url);
      onShare(); // a share that opened the app
    })();

    return () => { alive = false; handles.forEach((h) => h.remove()); };
  }, [router]);

  return null;
}
