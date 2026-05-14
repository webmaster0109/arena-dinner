/// <reference lib="webworker" />

type PrecacheEntry = string | { url: string; revision?: string | null };
type PushPayload = {
  notification_id?: string;
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
  type?: string;
  category?: string;
  metadata?: Record<string, unknown>;
};

const sw = self as unknown as ServiceWorkerGlobalScope;

const PRECACHE = 'arena-precache-v1';
const RUNTIME = 'arena-runtime-v1';
const PRECACHE_URLS = ((self as unknown as { __WB_MANIFEST: PrecacheEntry[] }).__WB_MANIFEST || [])
  .map((entry) => (typeof entry === 'string' ? entry : entry.url))
  .filter(Boolean);

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(PRECACHE)
      .then((cache) => Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url))))
      .then(() => sw.skipWaiting())
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => ![PRECACHE, RUNTIME].includes(key)).map((key) => caches.delete(key))))
      .then(() => sw.clients.claim())
  );
});

function networkFirst(request: Request) {
  return fetch(request)
    .then((response) => {
      const copy = response.clone();
      caches.open(RUNTIME).then((cache) => cache.put(request, copy));
      return response;
    })
    .catch(async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      const fallback = await caches.match('/index.html');
      return fallback || Response.error();
    });
}

function staleWhileRevalidate(request: Request) {
  return caches.match(request).then((cached) => {
    const fetchPromise = fetch(request)
      .then((response) => {
        const copy = response.clone();
        caches.open(RUNTIME).then((cache) => cache.put(request, copy));
        return response;
      })
      .catch(() => cached || Response.error());

    return cached || fetchPromise;
  });
}

sw.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== sw.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
    return;
  }

  if (['script', 'style', 'worker', 'image', 'font'].includes(request.destination)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

function parsePushPayload(event: PushEvent): PushPayload {
  if (!event.data) return {};
  try {
    return event.data.json() as PushPayload;
  } catch {
    return { body: event.data.text() };
  }
}

sw.addEventListener('push', (event) => {
  const payload = parsePushPayload(event);
  const title = payload.title || 'ArenaDinner';
  const options: NotificationOptions = {
    body: payload.body || '',
    icon: payload.icon || '/vite.svg',
    badge: payload.badge || payload.icon || '/vite.svg',
    tag: payload.tag || payload.notification_id || 'arena-notification',
    data: {
      url: payload.url || '/dashboard',
      notification_id: payload.notification_id,
      type: payload.type,
      category: payload.category,
      metadata: payload.metadata || {},
    },
  };

  event.waitUntil(sw.registration.showNotification(title, options));
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: string } | undefined;
  const targetUrl = new URL(data?.url || '/dashboard', sw.location.origin).href;

  event.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const existing = clientList.find((client) => {
        const clientUrl = new URL(client.url);
        const target = new URL(targetUrl);
        return clientUrl.origin === target.origin && clientUrl.pathname === target.pathname;
      });
      if (existing && 'focus' in existing) {
        return existing.focus();
      }
      return sw.clients.openWindow(targetUrl);
    })
  );
});
