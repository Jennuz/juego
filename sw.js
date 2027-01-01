const CACHE_NAME = 'football-match-v0.11.0';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/main.css',
  './js/ai.js',
  './js/animator.js',
  './js/audio.js',
  './js/controls.js',
  './js/cup.js',
  './js/game.js',
  './js/main.js',
  './js/match.js',
  './js/players.js',
  './js/replay.js',
  './js/stadium.js',
  './js/teams.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // No cachear archivos .glb pesados en el Service Worker
  if (event.request.url.endsWith('.glb')) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
