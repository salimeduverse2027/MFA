const CACHE = "madrasah-v3";
const FILES = ["./", "index.html", "app.css", "app.js", "data.js", "logic.js", "extras.js", "config.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
const SDK = ["app", "auth", "firestore"].map((n) => `https://www.gstatic.com/firebasejs/13.3.0/firebase-${n}.js`);
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE)
  .then(async (c) => { await c.addAll(FILES); await Promise.allSettled(SDK.map((u) => c.add(u))); }).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith("madrasah-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// Network first so updates arrive; cached copy when offline.
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  const ours = u.origin === location.origin || u.href.startsWith("https://www.gstatic.com/firebasejs/");
  if (e.request.method !== "GET" || !ours) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || Response.error())));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow("./"))));
});
