/* Thunder Mobile PWA Service Worker (scoped strictly to /mobile/)
 * Never caches auth tokens, private API responses, financial data, or workspace data.
 */
const STATIC_CACHE = "thunder-mobile-static-v2";
const STATIC_ASSETS = [
  "/mobile/manifest.webmanifest",
  "/mobile/icon-192.png",
  "/mobile/icon-512.png",
  "/mobile/icon-maskable-512.png",
  "/mobile/apple-touch-icon.png",
  "/mobile/chat-background.webp",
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
            .filter((k) => k.startsWith("thunder-mobile-") && k !== STATIC_CACHE)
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

  // Only cache static icon/manifest assets; never cache API, auth, RSC, or workspace pages.
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Network-only for all /bot and /mobile/* pages and data; return clean offline HTML only on navigation failure.
  if (
    request.mode === "navigate" &&
    (url.pathname === "/bot" || url.pathname.startsWith("/bot/") || url.pathname.startsWith("/mobile"))
  ) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Offline · Thunder</title><style>body{font-family:system-ui,-apple-system,sans-serif;background:#F9FBFA;color:#1C2430;display:flex;min-height:100dvh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center}.card{max-width:340px;background:#fff;border:1px solid #DCE5EF;border-radius:20px;padding:24px}.btn{margin-top:16px;display:inline-block;background:#FF7A1A;color:#fff;border:none;border-radius:12px;padding:10px 18px;font-weight:600;font-size:14px;cursor:pointer}</style></head><body><div class="card"><h1 style="margin:0 0 8px;font-size:18px">You're offline</h1><p style="margin:0;font-size:14px;color:#526174">Thunder Bot needs an active connection to reach your workspace. Reconnect and tap Retry.</p><button class="btn" onclick="location.reload()">Retry</button></div></body></html>`,
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
          ),
      ),
    );
  }
});
