/* The build replaces this marker with a version and the complete asset list. */
const { version, assets } = __OFFLINE_BUILD__;
const CACHE = `command-table-shell-${version}`;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await cache.addAll(assets);
      const response = await fetch(new Request('/', { cache: 'reload' }));
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw new Error('App page unavailable');
      await cache.put('/', response);
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
  })());
  // Do not replace the worker underneath a running game. Updates activate
  // when all existing app tabs close, keeping HTML and asset versions together.
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('command-table-shell-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Never intercept authentication, API calls, or the platform install flow.
  if (request.mode === 'navigate' && url.pathname === '/' && !url.search) {
    event.respondWith((async () => (await (await caches.open(CACHE)).match('/')) || fetch(request))());
  } else if (assets.includes(url.pathname) && !url.search) {
    event.respondWith((async () => (await (await caches.open(CACHE)).match(url.pathname)) || fetch(request))());
  }
});
self.addEventListener('message', event => {
  if (event.data?.type !== 'OFFLINE_STATUS') return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const ready = Boolean(await cache.match('/')) && (await Promise.all(assets.map(path => cache.match(path)))).every(Boolean);
    event.ports[0]?.postMessage({ ready });
  })());
});
