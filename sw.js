const CACHE_NAME = 'simpro-satpas-bwi-v27';
const ASSETS = [
  './',
  './index.html',
  './penguji-r2.html',
  './penguji-r4.html',
  './qr-pemohon.html',
  './cetak-massal.html',
  './styles.css?v=27',
  './rubrik.js?v=27',
  './qr.js?v=27',
  './app.js?v=27',
  './manifest.json',
  './manifest-r2.json',
  './manifest-r4.json',
  './icon.svg',
  './icon-r2.svg',
  './icon-r4.svg'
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
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  if (req.url.includes('script.google.com') || req.url.includes('googleusercontent.com')) {
    return;
  }

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    return;
  }
  const isStaticIcon = url.pathname.endsWith('.svg');

  if (isStaticIcon) {
    // Cache-first untuk ikon vektor statis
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

  // Network-first (revalidasi HTTP cache) untuk HTML/JS/CSS/JSON agar update langsung tampil di HP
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
