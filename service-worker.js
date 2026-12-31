'use strict';

const CACHE_PREFIX = 'hasatdefter-';
const CACHE_NAME = `${CACHE_PREFIX}app-v5.18.0`;
const APP_SHELL = [
  './',
  './design-system.css',
  './vendor/tailwind.css',
  './vendor/fonts.css',
  './vendor/chart.umd.js',
  './vendor/supabase.js',
  './vendor/icons.js',
  './vendor/fonts/dm-mono-latin-400-normal.woff2',
  './vendor/fonts/dm-mono-latin-ext-400-normal.woff2',
  './vendor/fonts/fraunces-latin-ext-opsz-normal.woff2',
  './vendor/fonts/fraunces-latin-opsz-normal.woff2',
  './vendor/fonts/inter-latin-ext-wght-normal.woff2',
  './vendor/fonts/inter-latin-wght-normal.woff2',
  './app.js',
  './app-logic.js',
  './product-catalog.js',
  './ledger.js',
  './analytics-engine.js',
  './cloud-sync.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];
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
  // Only the app's own files are cached; Supabase traffic always goes straight to the network.
  if (url.origin !== self.location.origin) return;

  // Keep the app document current when online; use the last good copy offline.
  // The page is stored under './': hosting redirects /index.html, and browsers refuse redirected copies here.
  if (request.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response && response.ok) {
            const copy = response.clone();
            return caches.open(CACHE_NAME).then(cache => cache.put('./', copy)).then(() => response);
          }
          return response;
        })
        .catch(() => caches.match('./'))
    );
    return;
  }

  // Scripts and styles must be fresh online so fixes are not masked by an older cached bundle.
  if (/\.(?:js|css)$/i.test(url.pathname)) {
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

  // Icons and fonts change rarely: serve them from the cache first.
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          return caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).then(() => response);
        }
        return response;
      });
    })
  );
});
