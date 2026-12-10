"use client";

// The Android app (HangTag.apk, from GitHub Releases) opens the website with ?apk=<version>.
// We remember that version, so Me → App updates can compare it with the latest release.

export const APK_REPO = process.env.NEXT_PUBLIC_APK_REPO || "SuhaibSam/PersonalCloset";
const KEY = "hangtag.apk";

/** Call on every page load: notes the app version when opened from the Android app. */
export function rememberAppVersion() {
  try {
    const v = new URLSearchParams(location.search).get("apk");
    if (v && /^[\w.-]{1,20}$/.test(v)) localStorage.setItem(KEY, v);
  } catch { /* storage unavailable */ }
}

/** The installed Android app's version, or null when not running in the app. */
export function installedAppVersion(): string | null {
  try {
    const inApp = document.referrer.startsWith("android-app://app.hangtag.twa") || localStorage.getItem(KEY) !== null;
    return inApp ? localStorage.getItem(KEY) ?? "1.0.0" : null;
  } catch { return null; }
}

export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
export const isIOS = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);

export type Release = { version: string; tag: string; notes: string; date: string; apk: string | null; page: string };

/** The newest published release on GitHub. */
export async function latestRelease(): Promise<Release> {
  const r = await fetch(`https://api.github.com/repos/${APK_REPO}/releases/latest`, { headers: { accept: "application/vnd.github+json" }, cache: "no-store" });
  if (r.status === 404) throw new Error("No app release found yet. (If the GitHub repository is private, releases can't be downloaded: it needs to be public.)");
  if (r.status === 403) throw new Error("GitHub is busy. Try again in a few minutes.");
  if (!r.ok) throw new Error(`Couldn't reach GitHub (${r.status}).`);
  const j = await r.json();
  const apk = (j.assets ?? []).find((a: { name: string }) => /\.apk$/i.test(a.name));
  return {
    version: String(j.tag_name ?? "").replace(/^v/i, ""), tag: j.tag_name, notes: String(j.body ?? "").trim(),
    date: j.published_at, apk: apk?.browser_download_url ?? null, page: j.html_url,
  };
}

/** True when `a` is a newer version than `b` (1.10.0 > 1.9.2). */
export function newer(a: string, b: string) {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0), pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

/** The app version that can open the phone's own gallery app (Choose photos). */
const NATIVE_PICK_FROM = "1.0.3";

/** True in the Android app when it can open the phone's gallery app itself. */
export function canPickNatively() {
  const v = installedAppVersion();
  return Boolean(v) && !newer(NATIVE_PICK_FROM, v!);
}

/**
 * Opens the phone's own gallery app (OnePlus Gallery, Google Photos…) from the Android app.
 * The chosen photos come back on the page `to` (e.g. "/add").
 */
export function pickNatively(to: string, opts: { mode?: string; multiple?: boolean } = {}) {
  const q = new URLSearchParams({ to });
  if (opts.mode) q.set("mode", opts.mode);
  if (opts.multiple) q.set("multiple", "1");
  location.href = `intent://pick?${q}#Intent;scheme=hangtag;package=app.hangtag.twa;end`;
}
