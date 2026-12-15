const CACHE_NAME = "ninety7-connect-v5";
const SHARE_DB_NAME = "ninety7-share-inbox";
const SHARE_STORE = "pending";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache
        .addAll([
          "/icon.svg?v=5",
          "/icon-192.png?v=5",
          "/icon-512.png?v=5",
          "/icon-maskable-512.png?v=5",
          "/apple-touch-icon.png?v=5",
          "/favicon.ico?v=5",
          "/manifest.webmanifest",
        ])
        .catch(() => {})
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      ),
    ])
  );
});

function openShareDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(SHARE_STORE)) {
        req.result.createObjectStore(SHARE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveSharedPayload(payload) {
  const db = await openShareDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHARE_STORE, "readwrite");
    tx.objectStore(SHARE_STORE).put(payload, "latest");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const title = formData.get("title") || "";
          const text = formData.get("text") || "";
          const sharedUrl = formData.get("url") || "";
          const rawFiles = formData.getAll("files");
          const files = [];

          for (const entry of rawFiles) {
            if (entry && typeof entry !== "string" && entry.size > 0) {
              const buffer = await entry.arrayBuffer();
              files.push({
                name: entry.name || "shared-file",
                type: entry.type || "application/octet-stream",
                size: entry.size,
                buffer,
              });
            }
          }

          await saveSharedPayload({
            title: String(title),
            text: String(text),
            url: String(sharedUrl),
            files,
            receivedAt: Date.now(),
          });
        } catch {
          // Ignore malformed payloads
        }
        return Response.redirect("/share-target?incoming=1", 303);
      })()
    );
    return;
  }

  // Immutable Next static chunks stay cache-first
  if (
    event.request.method === "GET" &&
    url.origin === self.location.origin &&
    url.pathname.startsWith("/_next/static/")
  ) {
    event.respondWith(
      caches.match(event.request).then(
        (cached) =>
          cached ||
          fetch(event.request).then((networkRes) => {
            if (networkRes && networkRes.ok) {
              const copy = networkRes.clone();
              caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
            }
            return networkRes;
          })
      )
    );
    return;
  }

  // Network-first for manifest and brand icons so updated logos propagate immediately
  if (
    event.request.method === "GET" &&
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/icon") ||
      url.pathname === "/manifest.webmanifest" ||
      url.pathname === "/favicon.ico" ||
      url.pathname === "/apple-touch-icon.png" ||
      url.pathname === "/brand-icon.ico")
  ) {
    event.respondWith(
      fetch(event.request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return networkRes;
        })
        .catch(() => caches.match(event.request))
    );
  }
});

self.addEventListener("push", (event) => {
  let data = { title: "Ninety7 Connect", body: "New shared message or file", url: "/" };
  try {
    if (event.data) {
      data = { ...data, ...event.data.json() };
    }
  } catch {
    if (event.data) data.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icon-192.png?v=5",
      badge: "/icon-192.png?v=5",
      tag: data.tag || "ninety7-push",
      renotify: true,
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
