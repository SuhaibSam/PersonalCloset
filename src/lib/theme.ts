// Light / dark appearance (Me → Appearance). Saved on this device; "system" follows the phone.

export type Theme = "light" | "dark" | "system";
export const THEME_KEY = "hangtag-theme";
const BG = { light: "#eceef1", dark: "#12151d" };

/** Runs in <head> before the page paints, so a dark page never flashes white first. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var h=document.documentElement;if(d)h.classList.add("dark");var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",d?"${BG.dark}":"${BG.light}")}catch(e){}})();`;

export function getTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "dark" || t === "system" ? t : "light";
  } catch { return "light"; }
}

const systemDark = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;

/** Puts the saved theme on the page (and the Android status bar, on app 2.2+). */
export function applyTheme(theme: Theme = getTheme()) {
  if (typeof document === "undefined") return;
  const dark = theme === "dark" || (theme === "system" && systemDark());
  const html = document.documentElement;
  html.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? BG.dark : BG.light);
  import("./native").then(async ({ HangTag, isNativeApp }) => {
    if (!isNativeApp()) return;
    try {
      // App 2.2+: paints the strips behind the clock and the gesture bar to match, with icons that show.
      await HangTag.setBars({ dark });
    } catch {
      // App 2.1 can't recolour those strips (they follow the phone), so at least make the icons
      // follow the phone too, instead of staying black on a black strip.
      const { SystemBars, SystemBarsStyle } = await import("@capacitor/core");
      await SystemBars.setStyle({ style: SystemBarsStyle.Default }).catch(() => {});
    }
  }).catch(() => {});
}

export function setTheme(theme: Theme) {
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode: applies for this visit */ }
  applyTheme(theme);
}

/** Keeps things in step when the phone switches between light and dark: the page on "system",
 *  and the app's status bar either way. Returns a cleanup. */
export function watchSystemTheme(): () => void {
  if (typeof matchMedia === "undefined") return () => {};
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const on = () => applyTheme();
  mq.addEventListener("change", on);
  return () => mq.removeEventListener("change", on);
}
