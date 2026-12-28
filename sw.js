const CACHE_NAME = "ink-iron-v24";
const ASSETS = [
  "/",
  "/index.html",
  "/styles.css",
  "/manifest.json",
  "/src/config.js",
  "/src/audio.js",
  "/src/network.js",
  "/src/engine.js",
  "/src/renderer.js",
  "/src/main.js",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/audio/extra_pyro.mp3",
  "/audio/extra_ghost.mp3",
  "/audio/extra_colossus.mp3",
  "/audio/extra_hero_down.mp3",
  "/audio/extra_hq_alert.mp3",
  "/audio/extra_blitz.mp3",
  "/audio/extra_dom_ally.mp3",
  "/audio/extra_dom_enemy.mp3",
  "/images/press_star.jpg",
  "/images/press_iron.jpg",
  "/images/press_winter.jpg",
  "/images/press_fog.jpg",
  "/images/press_pyro.jpg",
  "/images/press_ghost.jpg",
  "/images/press_colossus.jpg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.url.includes("/api/") || req.url.includes("/ws")) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
