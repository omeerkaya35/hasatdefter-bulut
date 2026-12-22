'use strict';

const CACHE_PREFIX = 'hasatdefter-';
const CACHE_NAME = `${CACHE_PREFIX}app-v21`;
const APP_SHELL = [
  './',
  './index.html',
  './design-system.css',
  './app-logic.js',
  './product-catalog.js',
  './analytics-engine.js',
  './cloud-sync.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];
const RUNTIME_ASSET_HOSTS = new Set([
  'cdn.tailwindcss.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
]);

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isAllowedRuntimeAsset = RUNTIME_ASSET_HOSTS.has(url.hostname);
  if (!isSameOrigin && !isAllowedRuntimeAsset) return;

  // Keep the app document current when online; use the last good copy offline.
  if (isSameOrigin && (request.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/'))) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            return caches.open(CACHE_NAME).then(cache => cache.put('./index.html', copy)).then(() => response);
          }
          return response;
        })
        .catch(() => caches.match('./index.html').then(cached => cached || caches.match('./')))
    );
    return;
  }

  // JavaScript must be fresh online so stock/accounting fixes are not masked by an older cached bundle.
  if (isSameOrigin && /\.js$/i.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            return caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).then(() => response);
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Cache the same-origin shell and approved CDN assets after their first successful load.
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response && (response.ok || response.type === 'opaque')) {
          const copy = response.clone();
          return caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).then(() => response);
        }
        return response;
      });
    })
  );
});
