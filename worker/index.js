// Custom service worker extensions for NexGigs
// This file is imported by next-pwa's generated sw.js

// Listen for push events
self.addEventListener("push", function (event) {
  if (!event.data) return;

  let data;
  try {
    data = event.data.json();
  } catch {
    data = {
      title: "NexGigs",
      body: event.data.text(),
    };
  }

  const title = data.title || "NexGigs";
  const options = {
    body: data.body || "",
    icon: data.icon || "/icons/icon-192.png",
    badge: data.badge || "/icons/icon-192.png",
    tag: data.tag || "nexgigs-notification",
    data: { link: data.link || "/dashboard" },
    requireInteraction: false,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// Handle notification click — open the linked page
self.addEventListener("notificationclick", function (event) {
  event.notification.close();

  let url = new URL("/notifications", self.location.origin);
  try {
    const requested = new URL(event.notification.data?.link || "/notifications", self.location.origin);
    if (requested.origin === self.location.origin && requested.protocol === url.protocol) url = requested;
  } catch {
    // Fall back to the in-app notification center.
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async function (clientList) {
      const current = clientList.find((client) => client.url === url.href);
      if (current) return current.focus();
      const existing = clientList.find((client) => new URL(client.url).origin === url.origin);
      // navigate() rejects for clients this worker does not control; fall back to a new window.
      const navigated = existing ? await existing.navigate(url.href).catch(() => null) : null;
      if (navigated) return navigated.focus();
      return self.clients.openWindow(url.href);
    })
  );
});
