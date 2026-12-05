// Hace que PalmaPOL funcione sin conexión y se actualice sola.
const CACHE = 'palmapol-v1.6.4';
const APP = ['./', 'index.html', 'styles.css', 'app.js', 'db.js', 'ocr.js', 'share.js', 'sync.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const VENDOR = ['vendor/tesseract.min.js', 'vendor/worker.min.js', 'vendor/mrz.js', 'vendor/qr.js', 'vendor/firebase.js', 'vendor/lang/eng.traineddata.gz', 'vendor/lang/mrz.traineddata.gz',
  'vendor/core/tesseract-core-simd-lstm.wasm.js', 'vendor/core/tesseract-core-lstm.wasm.js',
  'vendor/core/tesseract-core-relaxedsimd-lstm.wasm.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...APP, ...VENDOR])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Librerías pesadas: primero la copia guardada.
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res;
    })));
    return;
  }
  // La app: primero Internet (para recibir actualizaciones) y, sin conexión, la copia guardada.
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
