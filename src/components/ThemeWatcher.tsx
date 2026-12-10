"use client";

import { useEffect } from "react";
import { applyTheme, watchSystemTheme } from "@/lib/theme";

/** Applies the saved light/dark choice once the app has loaded, and follows the phone on "system". */
export function ThemeWatcher() {
  useEffect(() => {
    applyTheme();
    return watchSystemTheme();
  }, []);
  return null;
}
