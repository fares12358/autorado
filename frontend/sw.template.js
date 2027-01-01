// Autorado service worker. The build replaces __BUILD__ with the build id, so every deploy makes a new worker.
// Safe by design:
//  - it never touches the API, cookies or any other site: only GET requests to this site's own pages and files;
//  - pages (HTML) are always fetched from the network first, so a deploy is seen at once; the cached copy is only for being offline;
//  - /assets files have the build's hash in their name, so caching them can never serve a wrong file;
//  - a new worker waits until the person presses Update (the page then tells it to take over).
const BUILD = '__BUILD__';
const CACHE = `autorado-${BUILD}`;
const STATIC = /^\/(assets|fonts|brand)\//;
const NEVER = /^\/(api|version\.json|sw\.js|manifest\.webmanifest)(\/|$)/;

self.addEventListener('install', () => { /* no skipWaiting: the person decides when to switch */ });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('autorado-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || NEVER.test(url.pathname)) return; // the browser handles it as if there were no worker
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-store' });
        if (res.ok) { const c = await caches.open(CACHE); c.put('/index.html', res.clone()); }
        return res;
      } catch {
        return (await caches.match('/index.html')) || Response.error();
      }
    })());
    return;
  }
  if (STATIC.test(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    })());
  }
});
