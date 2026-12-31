// Opens the app offline without ever serving an old deploy: every request goes
// to the network first, and the copy saved from the last good answer is used
// only when the network fails. Flutter's own worker served the cached
// index.html first, so a deploy reached the phone one load late (see
// docs/web-deploy.md); this one never answers from the cache while online.
//
// Only the app itself is kept: this site's files, plus the engine and the
// Firebase scripts the page loads from gstatic. Scripture, timings and audio
// come from Firebase Storage and are already saved by the app (FileCache), so
// they are left alone. A file is kept once the app has used it, and the app
// also sends its bundled data, icons and language flags (offline_assets_web.dart)
// so switching plan or language works offline too.
// shortcut: other assets (fonts, sounds, other countries' flags) still need one
// online use first; add their folders there if one goes missing offline.

const CACHE = 'duoverse-offline';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Flutter's old worker left its own caches behind.
      .then((names) => Promise.all(
        names.filter((n) => n !== CACHE).map((n) => caches.delete(n)),
      ))
      .then(() => self.clients.claim()),
  );
});

function kept(url) {
  return url.origin === self.location.origin ||
    url.hostname === 'www.gstatic.com' ||
    url.hostname === 'fonts.gstatic.com';
}

// Every page of the app is the same index.html (404.html on Pages), and a
// cache-busting query (version.json's) would otherwise add an entry a load.
function keyFor(url, page) {
  if (page) return new URL('./', self.registration.scope).href;
  return url.origin === self.location.origin
    ? url.origin + url.pathname
    : url.href;
}

function save(key, response) {
  if (!response.ok && response.type !== 'opaque') return Promise.resolve();
  return caches.open(CACHE).then((c) => c.put(key, response));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || request.headers.has('range') || !kept(url)) {
    return;
  }
  const key = keyFor(url, request.mode === 'navigate');
  event.respondWith(
    fetch(request)
      .then((response) => {
        event.waitUntil(save(key, response.clone()));
        return response;
      })
      .catch(() => caches.match(key).then((hit) => hit || Response.error())),
  );
});

// The first load ran before this worker took over, so none of it went through
// the fetch handler above: index.html sends what it loaded, and it is saved
// here, so one visit online is enough to open offline.
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (!Array.isArray(data.loaded)) return;
  const all = data.loaded
    .map((href) => ({url: new URL(href), page: href === data.page}))
    .filter(({url}) => kept(url));
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(
    all.map(({url, page}) => {
      const key = keyFor(url, page);
      return cache.match(key).then((hit) => hit || fetch(url.href)
        .then((response) => save(key, response))
        .catch(() => {}));
    }),
  )));
});
