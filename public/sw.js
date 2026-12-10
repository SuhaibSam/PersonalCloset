// HangTag service worker. Its only job: receive photos shared from other apps
// ("Share → HangTag") and hand them to the /share page. Everything else goes
// straight to the network, so the app is never served out of date.

const SHARE_CACHE = "hangtag-share";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(receiveShare(event.request));
  }
});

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
