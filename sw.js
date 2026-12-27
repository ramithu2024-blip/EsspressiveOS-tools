const CACHE = 'espos-asset-studio-v11';
const CACHE_PREFIX = 'espos-asset-studio-v';
const WALLPAPER = new URL('./assets/default-theme/storm-240x240-rgb565be.bin', self.registration.scope).href;
const DEFAULT_THEME = [
  'storm-240x240-rgb565be.bin',
  'font-clock-d338f62fc5a5fb2a3dc7ea5326589fd3adda67c86ed656dc3cec6210de9b45bd.bmf',
  'font-date-2dfc316b2c31f5d48238e0ab5e87d9ec14ecfbfaf38c2971f6c10d988ed72d62.bmf',
  'font-meridiem-ae8b96232099ee816fd580c62bd8c1dccaf9b98c00df8ed50cefb4f40764c63f.bmf',
  'FantasqueSansMono-Bold.ttf',
  'FantasqueSansMono-Regular.ttf',
  'icon-nf-md-wifi-c707b01b9ede039142d9bc3df048f81efc268bef30785363d5099454909ea570.bmf',
  'icon-nf-md-wifi_lock-b8d32fa68439d32aa4151cdf3185f62cdebfae49864bd93eafd0932146844169.bmf',
  'icon-nf-md-wifi_lock_open-f0abc318b84edf5355921bf41304204d6a8805227f3c01da0b638c1b8749686f.bmf',
  'icon-nf-md-wifi_cog-6bc484dbcdc3850bd5f050aa995fc741d8c669960047e2c3a75fe3b5bef42428.bmf',
  'icon-nf-md-wifi_alert-e6c2950dde910de62ca8170f945a4fd3ee9386819b962c2be9c7903fd7acb230.bmf',
  'icon-nf-md-wifi_sync-bca943ed42d8b3cd316683970fcb08f46e1de135213ea78cc45595604ce9dd08.bmf',
  'icon-nf-md-connection-769b3b70f5b7a328a457344d92737b9380045ca7e9d333dc8ebdf6bedc6c74cf.bmf',
  'clock.json',
  'date.json',
  'wifi.json',
  'companion.json',
].map(name => `./assets/default-theme/${name}`);
const CORE = [
  './',
  './index.html',
  './styles.css',
  './studio.css',
  './app.js',
  './README.md',
  './assets/appearance.schema.json',
  './assets/fonts/FantasqueSansMNerdFontMono-Regular.ttf',
  './assets/fonts/FantasqueSansMNerdFont-OFL.txt',
  ...DEFAULT_THEME,
];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const oldNames = (await caches.keys()).filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE);
    for (const name of oldNames) {
      const previous = await caches.open(name);
      for (const request of await previous.keys()) {
        if (request.url === WALLPAPER || await cache.match(request)) continue;
        const response = await previous.match(request);
        if (response) await cache.put(request, response);
      }
    }
    await cache.addAll(CORE);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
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
