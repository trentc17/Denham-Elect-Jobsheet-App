// Service worker: lets the app open with no signal on site.
// - built assets (hashed file names) and fonts: cache-first
// - page navigations: network-first, falling back to the cached app shell
// - Supabase API/storage requests are never cached (always live data)
// Bump when this file changes. Built assets have hashed names, so new
// releases are picked up automatically.
const VERSION = 'v2';
const SHELL = `shell-${VERSION}`;
const ASSETS = `assets-${VERSION}`;
const PRECACHE = ['/', '/index.html', '/manifest.webmanifest', '/favicon.svg',
  '/fonts/DejaVuSansCondensed.ttf', '/fonts/DejaVuSansCondensed-Bold.ttf',
  '/fonts/DejaVuSansCondensed-Oblique.ttf', '/fonts/DejaVuSansCondensed-BoldOblique.ttf'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await shell.addAll(PRECACHE);
    try {
      const files = await (await fetch('/precache-manifest.json', { cache: 'no-store' })).json();
      const assets = await caches.open(ASSETS);
      await assets.addAll(files);
    } catch { /* dev build or offline: assets are cached as they're used */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => ![SHELL, ASSETS].includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (req.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(SHELL).then(c => c.put('/index.html', copy));
          return res;
        })
        .catch(() => caches.match('/index.html', { ignoreVary: true })),
    );
    return;
  }

  const sameOriginAsset = url.origin === self.location.origin &&
    (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/') || /\.(png|svg|webmanifest)$/.test(url.pathname));
  const googleFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (sameOriginAsset || googleFont) {
    event.respondWith(
      caches.match(req, { ignoreVary: true }).then(hit => hit || fetch(req).then(res => {
        if (res.ok || res.type === 'opaque') {
          const copy = res.clone();
          caches.open(ASSETS).then(c => c.put(req, copy));
        }
        return res;
      })),
    );
  }
});

// ---------------------------------------------------------------- notifications
// Phone notifications sent by the push-notify function (e.g. a job sheet was
// submitted). Tapping one opens the job in the app.
self.addEventListener('push', event => {
  let data;
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'Denham Electrical';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag,
    data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of windows) {
      if ('focus' in w) {
        await w.focus();
        if ('navigate' in w) await w.navigate(url).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
