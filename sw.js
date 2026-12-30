// Keeps the whole app on the device, so it opens at once and without a connection.
// The version comes from the files themselves: run `npm run stamp` after changing any of them.
const VERSION = '1872ed99a2';
const CACHE = `octave-${VERSION}`;
const FILES = ['./', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/languages.js', 'js/mic.js', 'js/pcm-worklet.js', 'js/transcriber.js', 'js/translator.js', 'js/strings.js', 'js/store.js', 'js/demo.js',
  'fonts/funnel-display-latin-wght-normal.woff2', 'fonts/funnel-display-latin-ext-wght-normal.woff2',
  'fonts/funnel-sans-latin-wght-normal.woff2', 'fonts/funnel-sans-latin-ext-wght-normal.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));

self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('octave-') && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  const key = request.mode === 'navigate' ? './' : request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((saved) => saved || fetch(request)));
});
