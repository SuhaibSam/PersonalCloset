"use client";

// Bridges to the HangTag Android app (Capacitor). On the website these are all no-ops:
// isNativeApp() is false and the normal web features are used.

import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export const isNativeApp = () => typeof window !== "undefined" && Capacitor.isNativePlatform();

export type PhotoAccess = "all" | "limited" | "none";
export type Album = { id: string; name: string; count: number; cover: string | null };
export type GalleryPhoto = { id: string; thumb: string };

interface HangTagNative {
  photoAccess(): Promise<{ access: PhotoAccess }>;
  requestPhotoAccess(): Promise<{ access: PhotoAccess }>;
  openAppSettings(): Promise<void>;
  albums(): Promise<{ albums: Album[]; total: number }>;
  photos(o: { album?: string; offset?: number; limit?: number }): Promise<{ items: GalleryPhoto[]; total: number }>;
  read(o: { id: string; maxSide?: number }): Promise<{ data: string; mime: string }>;
  takeShared(): Promise<{ ids: string[]; text?: string }>;
  /** app 2.2+: light or dark status/navigation bar icons to match the app's theme */
  setBars(o: { dark: boolean }): Promise<void>;
  /** app 2.3+: what the home-screen widget shows (today's and tomorrow's outfits) */
  setWidget(o: { days: { date: string; title: string; subtitle: string; image: string }[]; signedIn: boolean }): Promise<void>;
  addListener(event: "shared", fn: () => void): Promise<PluginListenerHandle>;
}

export const HangTag = registerPlugin<HangTagNative>("HangTag");

/** A photo from the phone (gallery or shared), as a File the web code already knows how to use. */
export async function readPhoto(id: string, name = "photo.jpg"): Promise<File> {
  const { data, mime } = await HangTag.read({ id, maxSide: 2048 });
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: mime || "image/jpeg" });
}

// ── Photos and links shared to HangTag from other apps ──────────────────────

let sharedFiles: File[] = [];
let sharedText = "";

/** Collects a pending share from the app (if any). True when there was one. */
export async function collectShare(): Promise<boolean> {
  if (!isNativeApp()) return false;
  const { ids = [], text } = await HangTag.takeShared();
  if (!ids.length && !text) return false;
  sharedFiles = await Promise.all(ids.map((id, i) => readPhoto(id, `shared-${i + 1}.jpg`).catch(() => null)))
    .then((f) => f.filter(Boolean) as File[]);
  sharedText = text ?? "";
  return sharedFiles.length > 0 || Boolean(sharedText);
}

/** What collectShare() found, for the /share page (only once). */
export function takeCollectedShare() {
  const out = { files: sharedFiles, text: sharedText };
  sharedFiles = []; sharedText = "";
  return out;
}

// ── Sharing out and saving files ────────────────────────────────────────────

const toBase64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1] ?? "");
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

/** Opens Android's share sheet with a file (a picture, a backup…): WhatsApp, Drive, "Save to Files"… */
export async function shareFileNative(blob: Blob, fileName: string, title: string) {
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  const { Share } = await import("@capacitor/share");
  const safe = fileName.replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "hangtag";
  const written = await Filesystem.writeFile({ path: safe, data: await toBase64(blob), directory: Directory.Cache });
  await Share.share({ title, files: [written.uri], dialogTitle: title });
}

/** Opens a web address in Chrome (downloads, Google sign-in…). */
export async function openInBrowser(url: string) {
  const { Browser } = await import("@capacitor/browser");
  await Browser.open({ url });
}

/** The installed app's version (e.g. "2.0.0"). */
export async function nativeAppVersion(): Promise<string | null> {
  if (!isNativeApp()) return null;
  const { App } = await import("@capacitor/app");
  return (await App.getInfo()).version;
}
