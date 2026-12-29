/* Thunder PWA Service Worker
 * Caches only static icons/manifest; never caches auth tokens, APIs, or workspace data.
 */
const STATIC_CACHE = "thunder-pwa-static-v1";
const STATIC_ASSETS = [
  "/manifest.webmanifest",
  "/mobile/icon-192.png",
  "/mobile/icon-512.png",
  "/mobile/icon-maskable-512.png",
  "/mobile/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => undefined)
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
            .filter((k) => k.startsWith("thunder-pwa-") && k !== STATIC_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept /mobile/* (handled by /mobile/sw.js) or /api/*
  if (url.pathname.startsWith("/mobile/") || url.pathname.startsWith("/api/")) {
    return;
  }

  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches
                .open(STATIC_CACHE)
                .then((cache) => cache.put(request, copy))
                .catch(() => undefined);
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/><title>Offline · Thunder</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#F6F7F8;color:#18181B;display:flex;min-height:100dvh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center}.card{max-width:340px;background:#fff;border:1px solid #E4E4E7;border-radius:20px;padding:24px;box-shadow:0 6px 20px rgba(15,23,42,.06)}.btn{margin-top:16px;display:inline-flex;min-height:44px;align-items:center;justify-content:center;background:#FA7929;color:#fff;border:none;border-radius:12px;padding:10px 20px;font-weight:600;font-size:14px;cursor:pointer}</style></head><body><div class="card"><h1 style="margin:0 0 8px;font-size:18px">You're offline</h1><p style="margin:0;font-size:14px;color:#64748B">Thunder needs an active internet connection to load your live workspace. Reconnect and tap Retry.</p><button class="btn" onclick="location.reload()">Retry</button></div></body></html>`,
            {
              status: 503,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "no-store",
              },
            },
          ),
      ),
    );
  }
});
