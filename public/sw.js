// Grouh Management service worker: web push for urgent task alerts (PWA).
// If the app is open and in front, the page shows its own incoming-task
// alert (ringtone + vibration), so no system notification is shown then.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data?.text() ?? "" }; }
  const url = data.url || `/tasks?incomingTask=${encodeURIComponent(data.taskId || "")}`;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const visible = windows.filter((client) => client.visibilityState === "visible" && client.focused);
    if (visible.length) {
      for (const client of visible) client.postMessage({ type: "grouh-urgent-task", taskId: data.taskId });
      return;
    }
    await self.registration.showNotification(data.title || "Urgent task", {
      body: data.body || "You have an urgent task.",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: `grouh-task-${data.taskId || Date.now()}`,
      renotify: true,
      requireInteraction: true,
      vibrate: [500, 180, 500, 180, 900, 400, 500, 180, 500, 180, 900],
      data: { url },
      actions: [{ action: "open", title: "Answer" }, { action: "dismiss", title: "Dismiss" }],
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "dismiss") return;
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
