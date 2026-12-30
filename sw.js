// Keeps the whole app on the device, so it opens at once and without a connection.
// The version comes from the files themselves: run `npm run stamp` after changing any of them.
const VERSION = '66f4a0280f';
const CACHE = `octave-${VERSION}`;
const FILES = ['./', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/languages.js', 'js/mic.js', 'js/pcm-worklet.js', 'js/transcriber.js', 'js/translator.js', 'js/gemini.js', 'js/checks.js', 'js/recap.js', 'js/strings.js', 'js/store.js', 'js/demo.js', 'js/clips.js', 'js/phrases.js',
  'js/offline.js', 'js/packs.js', 'js/packs-plan.js', 'js/engine-worker.js', 'js/engine.js', 'js/cantonese.js', 'js/ort/ort.js', 'js/ort/ort-wasm.js',
  'fonts/funnel-display-latin-wght-normal.woff2', 'fonts/funnel-display-latin-ext-wght-normal.woff2',
  'fonts/funnel-sans-latin-wght-normal.woff2', 'fonts/funnel-sans-latin-ext-wght-normal.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));

// The first version of the app cannot renew itself, so open copies of it are reloaded from here.
// Later versions do it themselves, when no conversation is going on.
const FIRST = 'octave-1872ed99a2';

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const names = (await caches.keys()).filter((n) => n.startsWith('octave-') && n !== CACHE);
  await Promise.all(names.map((n) => caches.delete(n)));
  await self.clients.claim();
  if (names.includes(FIRST)) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
})()));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  const key = request.mode === 'navigate' ? './' : request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((saved) => saved || fetch(request)));
});
