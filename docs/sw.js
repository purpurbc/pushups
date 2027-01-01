// Gör att sidan går att öppna utan nät. Hämtar alltid nytt först, sparat används bara när det inte går.
// Rör aldrig API:t, och sparar aldrig adressen med den personliga nyckeln.
const CACHE = 'pushups-sida';
const FILES = ['./', 'style.css', 'app.js', 'rules.js', 'config.js', 'icon.svg', 'icon.png', 'fonts/archivo.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const path = url.pathname.slice(new URL('./', self.location).pathname.length);
  const name = e.request.mode === 'navigate' && (path === '' || path === 'index.html') ? './' : path;
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !FILES.includes(name)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(name, res.clone()));
      return res;
    } catch {
      return (await cache.match(name)) || Response.error();
    }
  })());
});
