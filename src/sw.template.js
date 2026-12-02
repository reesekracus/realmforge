/* Realmforge service worker: lets the game install to a home screen and play with no connection.
 * Written into the build by vite.config.ts, which fills in the version and the file list. */
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CORE = `realmforge-${VERSION}`;
const MUSIC = 'realmforge-music';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CORE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CORE && k !== MUSIC).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.includes('/api/')) return; // saves always go to the server
  if (req.mode === 'navigate') {
    // The page itself: fresh when online, the cached copy when not.
    e.respondWith(fetch(req).then((r) => { const copy = r.clone(); if (r.ok && !r.redirected) caches.open(CORE).then((c) => c.put('./', copy)); return r; })
      .catch(() => caches.match('./', { ignoreSearch: true, ignoreVary: true })));
    return;
  }
  if (url.pathname.includes('/audio/music/')) {
    // Music is cached as it plays. Range requests from <audio> are answered from a whole cached copy when there is one.
    e.respondWith(caches.open(MUSIC).then(async (c) => {
      const hit = await c.match(url.pathname, { ignoreVary: true });
      if (hit) return req.headers.has('range') ? slice(hit, req.headers.get('range')) : hit;
      const r = await fetch(url.pathname);
      if (r.ok && r.status === 200) c.put(url.pathname, r.clone());
      return req.headers.has('range') && r.status === 200 ? slice(r, req.headers.get('range')) : r;
    }).catch(() => fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok && r.type === 'basic') { const copy = r.clone(); caches.open(CORE).then((c) => c.put(req, copy)); }
    return r;
  })));
});

/** Answers a byte-range request from a whole response, as Safari's <audio> insists on ranges. */
async function slice(res, range) {
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range || '');
  const start = m && m[1] ? +m[1] : 0, end = m && m[2] ? Math.min(+m[2], buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
    'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
}
