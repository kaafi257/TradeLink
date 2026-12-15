// SuqLink service worker: makes the app installable and keeps the shell available offline.
// It never touches Supabase or any other cross-origin request, so data and sign-in stay live.
// v2: a new name clears every older copy, so no one keeps seeing the old logo or name after a rename.
const CACHE = "suqlink-shell-v2";
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.add("/")).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put("/", copy)); return r; }).catch(() => caches.match("/")));
    return;
  }
  if (/\.(js|css|png|jpg|svg|woff2?|webmanifest)$/.test(url.pathname)) {
    // Built files in /assets/ have a new name whenever they change, so keeping them is safe.
    // Anything else (logo, icons, manifest) keeps its name, so fetch the fresh copy first and use the saved one only when offline.
    if (url.pathname.startsWith("/assets/")) {
      e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return r; })));
    } else {
      e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return r; }).catch(() => caches.match(req)));
    }
  }
});
