// オフラインでも開けるようにアプリ本体だけを保存する（写真は IndexedDB 側。ここには入らない）
const VERSION = 'v11';
const CACHE = 'tree-report-' + VERSION;
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-512.png',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'src/app.js', 'src/exif.js', 'src/locate.js', 'src/geo.js', 'src/store.js', 'src/image.js', 'src/backup.js', 'src/place.js', 'src/search.js', 'src/facility.js', 'src/mvt.js', 'src/muni.json'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tree-report-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // 地図タイルはそのまま
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
