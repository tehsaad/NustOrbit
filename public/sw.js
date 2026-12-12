/* Orbit service worker.
   - Web Push reminders.
   - Caches Orbit's static build files (/_next/static: content-hashed, never change)
     and icons, so repeat visits and the Android app load them from the device.
   - Keeps the offline view (/offline.html) on the device. When a page can't
     load (no connection, or Orbit itself is down), it shows that view, which
     reads the student's last synced data saved on this device.
   Private pages, API responses and anything user-specific are never cached
   here: the saved copy lives in the page's own storage and is removed on sign-out. */
const STATIC_CACHE = "orbit-static-v3";
const MAX_STATIC_ENTRIES = 250;
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" })))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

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

const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orbit · offline</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0e1538;color:#eef1ff;text-align:center}button{margin-top:1rem;padding:.6rem 1.2rem;border-radius:999px;border:0;background:#ffb020;color:#18204a;font-weight:600;font-size:1rem}</style>
</head><body><div><h1>You're offline</h1><p>Orbit will load again when you're back online.</p><button onclick="location.reload()">Try again</button></div></body></html>`;

/** The saved-copy page, or a plain offline notice if it was never stored. */
async function offlineResponse() {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(OFFLINE_URL);
  return hit ?? new Response(FALLBACK_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

/** Keeps the stored offline view current whenever the browser is online. */
async function refreshOfflinePage() {
  try {
    const res = await fetch(OFFLINE_URL, { cache: "no-cache" });
    if (res.ok) await (await caches.open(STATIC_CACHE)).put(OFFLINE_URL, res);
  } catch {
    /* offline: keep the stored copy */
  }
}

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
  if (url.origin === self.location.origin && url.pathname === OFFLINE_URL) {
    event.respondWith(fetch(req).catch(() => offlineResponse()));
    return;
  }
  if (req.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Orbit (or Vercel) is down: show the saved copy instead of an error page.
          if (res.status === 502 || res.status === 503 || res.status === 504) return offlineResponse();
          if (url.pathname === "/dashboard" && res.ok) event.waitUntil(refreshOfflinePage());
          return res;
        })
        .catch(() => offlineResponse()),
    );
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
