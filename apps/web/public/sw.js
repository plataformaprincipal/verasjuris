/* Guarda só arquivos públicos com nome versionado. Páginas sempre vêm da rede; sem rede, mostra a última inicial. */
const CACHE = "vj-shell-v3";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add("/").catch(() => undefined)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => (await caches.match("/")) ?? Response.error()),
    );
  }
});

self.addEventListener("push", (event) => {
  let notice = {};
  try {
    notice = event.data?.json() ?? {};
  } catch {
    // Aviso sem conteúdo legível: mostra só que há algo novo.
  }
  event.waitUntil(
    self.registration.showNotification(notice.title ?? "VerasJuris", {
      body: notice.body ?? "Você tem um aviso novo.",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: notice.tag,
      renotify: Boolean(notice.tag),
      requireInteraction: String(notice.tag ?? "").startsWith("call:"),
      data: { href: notice.href ?? "/app/avisos" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Só abre telas do próprio site.
  const target = new URL(event.notification.data?.href ?? "/app/avisos", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (open) => {
      const tab = open[0];
      if (!tab) return self.clients.openWindow(target.href);
      await tab.focus();
      return tab.navigate(target.href);
    }),
  );
});
