/**
 * Subpath-safe Service Worker for GitHub Pages & Cloud Hosting:
 * - Never precaches missing root paths so SW install always succeeds.
 * - Network-first with 3-second timeout for navigation / HTML.
 * - Cache-first with bounded LRU eviction for immutable `.glb` (max 12), `.webp` (max 150), and JS/vendor assets.
 * - Leaves `.usdz` untouched for iOS AR Quick Look.
 */
/// <reference lib="webworker" />
const sw = self as unknown as ServiceWorkerGlobalScope;

const SHELL_CACHE = 'ar-menu-shell-v3';
const MENU_CACHE = 'ar-menu-data-v3';
const MODEL_CACHE = 'ar-menu-models-v3';
const IMG_CACHE = 'ar-menu-images-v3';
const ALL_CACHES = new Set([SHELL_CACHE, MENU_CACHE, MODEL_CACHE, IMG_CACHE]);

sw.addEventListener('install', (event: ExtendableEvent) => {
  event.waitUntil(caches.open(SHELL_CACHE));
});

sw.addEventListener('activate', (event: ExtendableEvent) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => !ALL_CACHES.has(k)).map((k) => caches.delete(k)))),
  );
});

async function trimCache(cacheName: string, maxEntries: number): Promise<void> {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    await Promise.all(keys.slice(0, keys.length - maxEntries).map((k) => cache.delete(k)));
  }
}

async function networkFirstWithTimeout(req: Request, cacheName: string, timeoutMs: number): Promise<Response> {
  const cache = await caches.open(cacheName);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(req, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.status === 200 && res.type === 'basic') {
      void cache.put(req, res.clone());
    }
    return res;
  } catch {
    clearTimeout(timer);
    const cached = await cache.match(req);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('x-sw-cache', '1');
      return new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers });
    }
    return new Response('Offline — reconnect to load the 3D & AR menu.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function cacheFirstBounded(req: Request, cacheName: string, maxEntries: number): Promise<Response> {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
    await cache.put(req, res.clone());
    void trimCache(cacheName, maxEntries);
  }
  return res;
}

sw.addEventListener('fetch', (event: FetchEvent) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // USDZ / Scene Viewer fetches are OS-level; SW leaves `.usdz` untouched
  if (url.pathname.endsWith('.usdz')) return;

  if (url.pathname.includes('/a/m/') && url.pathname.endsWith('.glb')) {
    event.respondWith(cacheFirstBounded(req, MODEL_CACHE, 12));
    return;
  }
  if (url.pathname.includes('/a/p/') || url.pathname.includes('/a/brand/') || req.destination === 'image') {
    event.respondWith(cacheFirstBounded(req, IMG_CACHE, 150));
    return;
  }
  if (url.origin === sw.location.origin && (url.pathname.includes('/assets/') || url.pathname.includes('/vendor/'))) {
    event.respondWith(cacheFirstBounded(req, SHELL_CACHE, 40));
    return;
  }
  if (url.origin === sw.location.origin && req.mode === 'navigate') {
    event.respondWith(networkFirstWithTimeout(req, MENU_CACHE, 3000));
  }
});
