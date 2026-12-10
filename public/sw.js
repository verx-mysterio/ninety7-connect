const CACHE_NAME = "ninety7-connect-v1";
const SHARE_DB_NAME = "ninety7-share-inbox";
const SHARE_STORE = "pending";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(["/icon.svg", "/manifest.webmanifest"]).catch(() => {}))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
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

  // Intercept Android Web Share Target POST requests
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
          // Ignore malformed share payloads and redirect anyway
        }
        return Response.redirect("/share-target?incoming=1", 303);
      })()
    );
    return;
  }
});
