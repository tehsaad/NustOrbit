/* Orbit service worker.
   - Web Push reminders.
   - Caches Orbit's static build files (/_next/static: content-hashed, never change)
     and icons, so repeat visits and the Android app load them from the device.
   - Shows a small offline page when a navigation fails.
   Private pages, API responses and anything user-specific are never cached. */
const STATIC_CACHE = "orbit-static-v2";
const MAX_STATIC_ENTRIES = 250;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("orbit-") && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isStatic(url) {
  return url.origin === self.location.origin && (url.pathname.startsWith("/_next/static/") || url.pathname === "/icon.svg" || url.pathname.startsWith("/icon"));
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_STATIC_ENTRIES; i++) await cache.delete(keys[i]);
}

const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orbit · offline</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0e1538;color:#eef1ff;text-align:center}button{margin-top:1rem;padding:.6rem 1.2rem;border-radius:999px;border:0;background:#ffb020;color:#18204a;font-weight:600;font-size:1rem}</style>
</head><body><div><h1>You're offline</h1><p>Orbit will load again when you're back online.</p><button onclick="location.reload()">Try again</button></div></body></html>`;

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (isStatic(url)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === "basic") {
          await cache.put(req, res.clone());
          trim(cache);
        }
        return res;
      }),
    );
    return;
  }
  if (req.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(fetch(req).catch(() => new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
  }
});
self.addEventListener("push", (event) => {
  let data = { title: "Orbit", body: "", url: "/" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    /* ignore malformed payloads */
  }
  event.waitUntil(
    self.registration.showNotification(String(data.title).slice(0, 120), {
      body: String(data.body ?? "").slice(0, 300),
      icon: "/icon.svg",
      badge: "/icon.svg",
      data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/" },
      tag: "orbit-reminder",
      renotify: true,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) if ("focus" in w) return w.navigate(url).then((c) => c?.focus());
      return self.clients.openWindow(url);
    }),
  );
});
