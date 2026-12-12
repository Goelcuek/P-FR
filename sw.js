/* Offline cache: serve the app shell from cache, refresh it in the background. */
const CACHE = 'pfr-v11';
const SHELL = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icon.svg',
  'js/i18n.js', 'js/lang-tr.js', 'js/util.js', 'js/icons.js', 'js/zip.js', 'js/xlsx.js', 'js/db.js', 'js/companion.js', 'js/disk.js', 'js/sync.js', 'js/explorer.js', 'js/types.js', 'js/store.js', 'js/templates.js', 'js/cards.js',
  'js/route.js', 'js/canvas.js', 'js/inspector.js', 'js/views.js', 'js/app.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then((hit) => {
    const net = fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});
