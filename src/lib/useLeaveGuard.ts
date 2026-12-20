"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ask } from "@/components/Ask";
import { isNativeApp } from "./native";

// "Leave without saving?" for pages with unsaved changes (the outfit editor, a piece's details).
// Asked in HangTag's own sheet when you tap a link, the bottom bar, the back button or the
// Android back gesture. Only closing or reloading the browser tab uses the browser's own
// question (on the website; there's nothing to ask in the app), as that's all a browser allows.

const MESSAGE = "Leave without saving? Your changes will be lost.";
const leave = () => ask(MESSAGE, { yes: "Leave", no: "Keep editing", danger: true });

export function useLeaveGuard(dirty: boolean) {
  const router = useRouter();
  const dirtyRef = useRef(dirty);
  const armed = useRef(false);   // an extra history entry is in place to catch "back"
  const asking = useRef(false);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    // back button / gesture: an extra entry for this same page, so "back" lands here first
    if (!armed.current) {
      history.pushState({ ...(history.state ?? {}), hangtagGuard: true }, "", location.href);
      armed.current = true;
    }
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      e.preventDefault(); e.stopPropagation(); // before the link's own handler
      if (asking.current) return;
      asking.current = true;
      leave().then((go) => {
        asking.current = false;
        if (!go) return;
        dirtyRef.current = false;
        const to = url.pathname + url.search + url.hash;
        // replace the extra entry instead of adding after it, so Back from there skips it
        if (armed.current) { armed.current = false; router.replace(to); } else router.push(to);
      });
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = ""; } };
    document.addEventListener("click", onClick, true);
    if (!isNativeApp()) window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [dirty, router]);

  // "back" pops the extra entry: ask, and either stay (put it back) or really go back
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (!armed.current || (e.state as { hangtagGuard?: boolean } | null)?.hangtagGuard) return;
      armed.current = false;
      if (!dirtyRef.current) { history.back(); return; } // saved since: skip the extra step
      if (asking.current) return;
      asking.current = true;
      leave().then((go) => {
        asking.current = false;
        if (go) { dirtyRef.current = false; history.back(); }
        else { history.pushState({ ...(history.state ?? {}), hangtagGuard: true }, "", location.href); armed.current = true; }
      });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /** After saving: go to another page (taking the extra entry's place, so Back works as before). */
  return {
    go: (to: string) => {
      dirtyRef.current = false;
      if (armed.current) { armed.current = false; router.replace(to); } else router.push(to);
    },
  };
}
