// Homie service worker: shows push notifications and opens the app when one is tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let msg = {};
  try {
    msg = e.data.json();
  } catch {
    msg = { body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(self.registration.showNotification(msg.title || "Homie", {
    body: msg.body || "",
    icon: "logo-192.png",
    badge: "logo-192.png",
    tag: msg.code || "homie",
    renotify: msg.level === "critical",
    requireInteraction: msg.level === "critical",
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((list) =>
    list.length ? list[0].focus() : self.clients.openWindow("./")));
});
