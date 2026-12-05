self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function notificationUrl(link) {
  const fallback = new URL("/notifications", self.location.origin);
  try {
    const target = new URL(link || fallback, fallback);
    return target.origin === fallback.origin ? target.href : fallback.href;
  } catch {
    return fallback.href;
  }
}

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }
  if (!payload || typeof payload !== "object") return;
  const data = payload.data || {};
  const notification = payload.notification || {};
  event.waitUntil(Promise.all([
    self.registration.showNotification(notification.title || data.title || "EdBook", {
      body: notification.body || data.body || "",
      icon: "/edbook-icon-maskable-192.png",
      tag: data.notificationId || payload.fcmMessageId || payload.message_id,
      data: { link: notificationUrl(data.link || payload.fcmOptions?.link) },
    }),
    self.clients.matchAll({ type: "window" }).then((clients) => {
      for (const client of clients) client.postMessage({ type: "edbook-notifications" });
    }),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = notificationUrl(event.notification.data?.link);
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = clients.find((client) => client.url === target);
    if (existing) return existing.focus();
    const client = clients.find((entry) => new URL(entry.url).origin === self.location.origin);
    if (client) {
      const navigated = await client.navigate(target).catch(() => null);
      if (navigated) return navigated.focus();
    }
    return self.clients.openWindow(target);
  })());
});
