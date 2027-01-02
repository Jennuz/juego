const CACHE_NAME = 'football-match-v0.23.0';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/main.css',
  './assets/motion/moves.json',
  './assets/motion/football.json',
  './js/ai.js',
  './js/animator.js',
  './js/audio.js',
  './js/ball.js',
  './js/bench.js',
  './js/career.js',
  './js/club.js',
  './js/commentary.js',
  './js/controls.js',
  './js/cup.js',
  './js/effects.js',
  './js/fans.js',
  './js/game.js',
  './js/league.js',
  './js/main.js',
  './js/match.js',
  './js/motion.js',
  './js/pitch.js',
  './js/players.js',
  './js/referee.js',
  './js/replay.js',
  './js/sky.js',
  './js/stadium.js',
  './js/teams.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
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

  // Los robots pesan mucho y no se guardan; los futbolistas sí, para que no falten con mala señal
  if (event.request.url.endsWith('.glb') && !event.request.url.includes('/players/')) return;

  // Los archivos del juego se confirman siempre con el servidor: así no se mezclan dos versiones
  const own = new URL(event.request.url).origin === self.location.origin;
  const request = own ? fetch(event.request.url, { cache: 'no-cache' }) : fetch(event.request);

  event.respondWith(
    request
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
