// HangTag service worker.
//  1. Photos shared from other apps ("Share → HangTag") are handed to the /share page.
//  2. Works offline: the app, your data and your photos are kept on this device as you use them,
//     and shown from there when there's no internet. When there is internet, everything comes
//     fresh from the network first, so the app is never out of date.
// Nothing is kept for other people: on sign-out (or another account signing in) the copies are
// deleted (the app sends "clear").

const VERSION = "v1";
const SHARE_CACHE = "hangtag-share";
const STATIC = `hangtag-static-${VERSION}`;   // the app's code, styles, fonts, icons (never change once built)
const PAGES = `hangtag-pages-${VERSION}`;     // the app's pages
const DATA = `hangtag-data-${VERSION}`;       // your clothes, outfits… as last loaded
const PHOTOS = `hangtag-photos-${VERSION}`;   // your photos, as last loaded
const KEEP = [SHARE_CACHE, STATIC, PAGES, DATA, PHOTOS];
const LIMIT = { [PAGES]: 60, [DATA]: 400, [PHOTOS]: 1500, [STATIC]: 600 };
const START = ["/closet", "/outfits", "/today", "/settings", "/friends"];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // the main pages and their code, so the app opens offline even before you've visited them
  event.waitUntil(precache().catch(() => {}));
});

self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith("hangtag-") && !KEEP.includes(name)) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener("message", (event) => {
  if (event.data?.type === "clear") {
    event.waitUntil(Promise.all([DATA, PHOTOS, PAGES].map((n) => caches.delete(n))));
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === "POST" && url.origin === location.origin && url.pathname === "/share-target") return event.respondWith(receiveShare(req));
  if (req.method !== "GET") return;

  if (url.origin === location.origin) {
    if (url.pathname.startsWith("/offline-photo/")) return event.respondWith(offlinePhoto(decodeURIComponent(url.pathname.slice(15))));
    if (url.pathname.startsWith("/_next/static/") || /\.(?:png|svg|ico|webmanifest|woff2?)$/.test(url.pathname)) return event.respondWith(cacheFirst(req, STATIC));
    if (url.pathname.startsWith("/api/")) {
      // only things worth seeing offline; never sign-in, Drive, account, admin actions or jobs
      if (/^\/api\/(polls|photos|weather)/.test(url.pathname)) return event.respondWith(networkFirst(req, DATA, url.href));
      return;
    }
    if (req.mode === "navigate") return event.respondWith(page(req, url));
    if (req.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return event.respondWith(networkFirst(req, PAGES, `${url.origin}${url.pathname}#rsc`, true));
    return;
  }

  const photo = photoPath(url);
  if (photo) return event.respondWith(photoFetch(req, photo));
  // the database's answers (Supabase), e.g. your clothes and outfits
  if (/\/rest\/v1\//.test(url.pathname)) return event.respondWith(networkFirst(req, DATA, url.href));
});

// ── strategies ───────────────────────────────────────────────────────────────────────────

async function cacheFirst(req, name) {
  const hit = await caches.match(req, { cacheName: name, ignoreSearch: false });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) put(name, req, res.clone());
  return res;
}

/** The network; if that fails, the last copy. `quiet`: fail as an error (Next then loads the whole page). */
async function networkFirst(req, name, key, quiet = false) {
  try {
    const res = await fetch(req);
    if (res.ok && res.type !== "opaque") put(name, key, res.clone());
    return res;
  } catch (e) {
    const hit = await caches.match(key, { cacheName: name });
    if (hit) return hit;
    if (quiet) return Response.error();
    return new Response(JSON.stringify({ error: "You're offline. This will load once you're back online." }), { status: 503, headers: { "content-type": "application/json", "x-hangtag-offline": "1" } });
  }
}

async function page(req, url) {
  const key = `${url.origin}${url.pathname}`;
  try {
    const res = await fetch(req);
    if (res.ok && res.headers.get("content-type")?.includes("text/html")) put(PAGES, key, res.clone());
    return res;
  } catch (e) {
    return (await caches.match(key, { cacheName: PAGES }))
      // every page of the app starts the same way, so another one stands in, and the app shows the right page
      ?? (await caches.match(`${url.origin}/closet`, { cacheName: PAGES }))
      ?? (await anyPage())
      ?? new Response(OFFLINE_PAGE, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
}

async function anyPage() {
  const cache = await caches.open(PAGES);
  for (const k of await cache.keys()) if (!k.url.includes("#rsc")) return cache.match(k);
  return null;
}

// ── photos ───────────────────────────────────────────────────────────────────────────────

/** Which photo a link is for, whatever the link's host or signature: "user/item/photo.png". */
function photoPath(url) {
  if (url.hostname.endsWith(".r2.cloudflarestorage.com")) return url.pathname.split("/").slice(2).map(decodeURIComponent).join("/") || null;
  const m = url.pathname.match(/\/storage\/v1\/object\/(?:sign|public|authenticated)\/wardrobe\/(.+)$/);
  return m ? m[1].split("/").map(decodeURIComponent).join("/") : null;
}
const photoKey = (path) => `${location.origin}/__photo/${encodeURIComponent(path)}`;

async function photoFetch(req, path) {
  try {
    // always as a CORS request: the same copy then works for <img> and for the app reading it
    const res = await fetch(req.url, { mode: "cors", credentials: "omit", cache: "no-store" });
    if (res.ok) put(PHOTOS, photoKey(path), res.clone());
    return res;
  } catch (e) {
    return (await caches.match(photoKey(path), { cacheName: PHOTOS })) ?? Response.error();
  }
}

async function offlinePhoto(path) {
  return (await caches.match(photoKey(path), { cacheName: PHOTOS })) ?? new Response("", { status: 404 });
}

// ── helpers ──────────────────────────────────────────────────────────────────────────────

const trimming = {};
async function put(name, key, res) {
  try {
    const cache = await caches.open(name);
    await cache.put(key, res);
    // keep each kind of copy to a sensible size (oldest go first)
    if (trimming[name]) return;
    trimming[name] = true;
    setTimeout(async () => {
      trimming[name] = false;
      const keys = await cache.keys();
      const over = keys.length - (LIMIT[name] ?? 500);
      for (let i = 0; i < over; i++) await cache.delete(keys[i]);
    }, 5000);
  } catch (e) { /* storage full or private mode: offline copies are a bonus */ }
}

async function precache() {
  const cache = await caches.open(PAGES), assets = new Set();
  for (const path of START) {
    const res = await fetch(path, { credentials: "same-origin" }).catch(() => null);
    if (!res?.ok) continue;
    const html = await res.clone().text();
    await cache.put(`${location.origin}${path}`, res);
    for (const m of html.matchAll(/["'](\/_next\/static\/[^"'?#]+)["']/g)) assets.add(m[1]);
  }
  const statics = await caches.open(STATIC);
  await Promise.all([...assets].map(async (a) => { if (!(await statics.match(a))) await statics.add(a).catch(() => {}); }));
}

const OFFLINE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HangTag</title>
<style>body{font-family:system-ui,sans-serif;background:#eef0f4;color:#1b2130;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center}
.c{max-width:340px}h1{font-size:24px;margin:0 0 8px}p{color:#5b6275;line-height:1.5}button{margin-top:16px;font:inherit;font-weight:600;border:0;border-radius:999px;padding:12px 22px;background:#1b2130;color:#fff}</style></head>
<body><div class="c"><h1>You're offline</h1><p>Open HangTag once with internet, and after that your closet works offline too.</p><button onclick="location.reload()">Try again</button></div></body></html>`;

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const cache = await caches.open(SHARE_CACHE);
    for (const key of await cache.keys()) await cache.delete(key); // only the latest share is kept
    const files = form.getAll("photos").filter((f) => f && typeof f !== "string" && f.size > 0);
    await Promise.all(files.slice(0, 10).map((f, i) =>
      cache.put(`/shared/${i}`, new Response(f, { headers: { "content-type": f.type || "image/jpeg", "x-name": encodeURIComponent(f.name || `photo-${i}.jpg`) } }))));
    const meta = { count: Math.min(files.length, 10), title: form.get("title") || "", text: form.get("text") || "", url: form.get("url") || "", at: Date.now() };
    await cache.put("/shared/meta", new Response(JSON.stringify(meta), { headers: { "content-type": "application/json" } }));
  } catch (e) {
    // fall through to the share page, which explains what happened
  }
  return Response.redirect("/share", 303);
}
