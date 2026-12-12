// Chess Coach service worker: makes the app installable and lets it open offline.
// Pages: network first (so every deploy shows up right away), cached copy when offline.
// Scripts, pieces, engine, icons, CDN libraries and fonts: served from cache, refreshed in the background.
// Game sites and Supabase are never cached.
const SHELL = 'cc-shell-v2';
const ASSETS = 'cc-assets-v1';
const CDN = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(['./', 'manifest.webmanifest', 'icons/icon-192.png'])).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== ASSETS) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  if (req.mode === 'navigate' && same) { e.respondWith(page(req)); return; }
  if (same && !url.pathname.endsWith('/sw.js')) { e.respondWith(asset(req, url)); return; }
  if (CDN.includes(url.hostname)) { e.respondWith(asset(req, url)); return; }
  // everything else (chess.com, lichess, supabase) goes straight to the network
});

async function page(req) {
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch {
    return (await c.match(req, { ignoreSearch: true })) || (await c.match('./')) || Response.error();
  }
}

async function asset(req, url) {
  const c = await caches.open(ASSETS);
  const hit = await c.match(req);
  const fresh = fetch(req).then(async res => {
    if (res.ok || res.type === 'opaque') {
      // a new ?v= stamp replaces the old copy of the same file
      if (url.origin === self.location.origin && url.searchParams.has('v')) {
        for (const k of await c.keys()) {
          const ku = new URL(k.url);
          if (ku.pathname === url.pathname && ku.search !== url.search) c.delete(k);
        }
      }
      c.put(req, res.clone());
    }
    return res;
  }).catch(() => null);
  if (hit) { fresh.catch(() => {}); return hit; }
  return (await fresh) || Response.error();
}
