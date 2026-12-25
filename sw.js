const CACHE = 'espos-asset-studio-v4';
const CORE = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './README.md',
  './assets/appearance.schema.json',
  './assets/fonts/FantasqueSansMNerdFontMono-Regular.ttf',
  './assets/fonts/FantasqueSansMNerdFont-OFL.txt',
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put(request, copy));
    }
    return response;
  })));
});
