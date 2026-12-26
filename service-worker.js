/* Precaches the whole app. Change VERSION whenever any file changes, so tablets pick up the update. */
const VERSION = 'ot-wall-1.1.0';
const FILES = [
  './', 'index.html', 'manifest.json', 'css/app.css',
  'fonts/marcellus.woff2', 'fonts/figtree-400.woff2', 'fonts/figtree-600.woff2', 'fonts/figtree-700.woff2',
  'vendor/fflate.js',
  'js/config.js', 'js/logo.js', 'js/fontdata.js', 'js/core.js', 'js/poster.js', 'js/db.js', 'js/search.js', 'js/store.js', 'js/sync.js',
  'js/pad.js', 'js/ui.js', 'js/kiosk.js', 'js/import.js', 'js/admin.js', 'js/testdata.js', 'js/worker.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'
];
self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('ot-wall-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
/* A new version waits until the admin taps "Update now" or the app is fully closed: never mid-signature. */
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Apps Script calls go straight to the network
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('index.html'));
    return hit || fetch(e.request);
  })());
});
