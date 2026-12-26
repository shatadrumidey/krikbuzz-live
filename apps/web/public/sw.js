// Keeps the app's own files so it opens with no signal. Scores come from the socket and IndexedDB, never from here.
const CACHE = "krikbuzz-shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const page = await fetch("/index.html", { cache: "no-cache" });
    const assets = [...(await page.clone().text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await cache.put("/index.html", page);
    await cache.addAll([...assets, "/fonts/caros-soft-regular.woff2", "/fonts/caros-soft-bold.woff2", "/fonts/KPRODisplay-Regular.ttf", "/favicon.svg"]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("push", (event) => {
  const { title = "Krikbuzz", body = "" } = event.data?.json() ?? {};
  // One tag, so a new wicket replaces the last instead of piling up.
  event.waitUntil(self.registration.showNotification(title, { body, tag: "wicket", renotify: true, icon: "/favicon.svg" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window" });
    await (open ? open.focus() : self.clients.openWindow("/"));
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (request.mode === "navigate") {
    // The page is always asked for first, so a new version shows at once when online.
    event.respondWith(fetch(request).then(async (res) => {
      if (res.ok) await (await caches.open(CACHE)).put("/index.html", res.clone());
      return res;
    }).catch(async () => (await caches.match("/index.html")) ?? Response.error()));
    return;
  }
  if (!/^\/(assets|fonts)\//.test(url.pathname) && url.pathname !== "/favicon.svg") return;
  event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then(async (res) => {
    if (res.ok) await (await caches.open(CACHE)).put(request, res.clone());
    return res;
  })));
});
