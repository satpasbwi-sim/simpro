const CACHE_NAME = 'simpro-satpas-bwi-v50';
const ASSETS = [
  './',
  './index.html',
  './qr-pemohon.html',
  './cetak-massal.html',
  './styles.css?v=50',
  './rubrik.js?v=50',
  './qr.js?v=50',
  './a5.js?v=50',
  './kalender.js?v=50',
  './app.js?v=50',
  './manifest.json',
  './icon-pemohon-192.png?ikon=2',
  './icon-pemohon-512.png?ikon=2',
  './icon-pemohon-maskable-512.png?ikon=2',
  './icon-r2-192.png?ikon=2',
  './icon-r4-192.png?ikon=2',
  './icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('simpro-satpas-bwi-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Jangan intersep subpath terisolasi /r2/, /r4/, dan /admin/ agar SW masing-masing memegang penuh
  if (url.pathname.includes('/r2/') || url.pathname.includes('/r4/') || url.pathname.includes('/admin/')) {
    return;
  }

  const isImmutableAsset =
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.png') ||
    (url.searchParams.has('v') && (url.pathname.endsWith('.css') || url.pathname.endsWith('.js')));

  if (isImmutableAsset) {
    // Cache-first untuk ikon & aset berversi (?v=34) agar startup instan
    event.respondWith(
      caches.match(req).then((cached) =>
        cached || fetch(req).then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
      )
    );
    return;
  }

  // Network-first untuk HTML/JSON agar update selalu cepat tampil
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
