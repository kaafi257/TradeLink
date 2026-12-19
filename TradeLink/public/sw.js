// Ashawa Online service worker: makes the app installable and keeps the shell available offline.
// It never touches Supabase or any other cross-origin request, so data and sign-in stay live.
// v4: a new name clears every older copy, including any bad copy of a style or script file saved during a deploy.
const CACHE = "ashawa-shell-v5";
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.add("/")).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put("/", copy)); } return r; }).catch(() => caches.match("/")));
    return;
  }
  if (/\.(js|css|png|jpg|svg|woff2?|webmanifest)$/.test(url.pathname)) {
    // Only keep a real file. During a deploy the host can answer an old file name with the home page (status 200),
    // and saving that as a style or script file leaves the whole site unstyled until the cache is cleared.
    const good = r => r.ok && !/text\/html/i.test(r.headers.get("content-type") || "");
    const save = r => { if (good(r)) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return r; };
    if (url.pathname.startsWith("/assets/")) {
      // Built files get a new name whenever they change, so a saved copy is safe, but only a good one is ever returned.
      e.respondWith(caches.match(req).then(hit => (hit && good(hit) ? hit : fetch(req).then(save))));
    } else {
      // Logo, icons and manifest keep their name, so fetch the fresh copy first and use the saved one only when offline.
      e.respondWith(fetch(req).then(save).catch(() => caches.match(req)));
    }
  }
});
