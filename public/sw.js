/*
 * Service Worker léger de Presse BnF.
 *
 * - rend l'application installable (Chrome, Edge, Safari) ;
 * - met en cache la coquille de l'application pour un démarrage rapide et un
 *   affichage hors ligne (les derniers articles sont conservés côté client) ;
 * - ne met JAMAIS en cache l'API (/api/*) ni les ressources d'autres origines
 *   (BnF, Europresse, sites de presse).
 */

const CACHE_VERSION = "presse-bnf-v1";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;
/** Les ressources des anciennes versions déployées sont évincées au-delà de ce seuil. */
const MAX_STATIC_ENTRIES = 150;

const SHELL_URLS = [
  "/",
  "/manifest.json",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("presse-bnf-") && !key.startsWith(CACHE_VERSION))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Réseau d'abord, cache en secours (pages HTML). */
async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put("/", response.clone());
    return response;
  } catch (error) {
    const cached = (await cache.match(request)) || (await cache.match("/"));
    if (cached) return cached;
    throw error;
  }
}

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - maxEntries))) {
    await cache.delete(key);
  }
}

/** Cache d'abord (ressources statiques versionnées de Next.js). */
async function cacheFirst(request, event) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    event.waitUntil(
      cache.put(request, response.clone()).then(() => trimCache(cache, MAX_STATIC_ENTRIES)),
    );
  }
  return response;
}

/** Cache immédiat, puis mise à jour en arrière-plan (icônes, manifeste). */
async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  return network;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    // Seule la page d'accueil est mise en cache comme coquille hors ligne.
    if (url.pathname === "/") event.respondWith(networkFirst(request));
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, event));
    return;
  }

  if (url.pathname.startsWith("/icons/") || url.pathname === "/manifest.json") {
    event.respondWith(staleWhileRevalidate(request, event));
  }
});
