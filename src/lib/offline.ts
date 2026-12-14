"use client";

// Offline copies (kept by the service worker, public/sw.js): deleted when someone signs out or
// another account signs in on this device, so nobody sees someone else's closet.

const NAMES = ["hangtag-data-v1", "hangtag-photos-v1", "hangtag-pages-v1"];
const OWNER = "hangtag-offline-owner";

export async function clearOfflineCopies() {
  try { navigator.serviceWorker?.controller?.postMessage({ type: "clear" }); } catch { /* no worker */ }
  try { if (typeof caches !== "undefined") await Promise.all(NAMES.map((n) => caches.delete(n))); } catch { /* no caches */ }
  try { localStorage.removeItem(OWNER); } catch { /* no storage */ }
}

/** Call when someone is signed in: a different person than last time starts with no copies. */
export async function offlineCopiesFor(uid: string) {
  let last: string | null = null;
  try { last = localStorage.getItem(OWNER); } catch { /* no storage */ }
  if (last && last !== uid) await clearOfflineCopies();
  try { localStorage.setItem(OWNER, uid); } catch { /* no storage */ }
}
