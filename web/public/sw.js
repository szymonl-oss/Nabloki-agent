// Nabloki on the phone: shows decisions as notifications and handles their buttons.
// A button sends its signed token; the server checks it and that the decision still waits.
// The language of a notification: the one in the address it opens (/pl/… or /en/…).
const pl = (n) => {
  try {
    return new URL(n.data.url, self.location.origin).pathname.startsWith("/pl");
  } catch {
    return true;
  }
};

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Nabloki", body: event.data ? event.data.text() : "" };
  }
  const actions = (data.actions || []).slice(0, 2);
  event.waitUntil(
    self.registration.showNotification(data.title || "Nabloki", {
      body: data.body || "",
      tag: data.tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: data.url || "/app", actions },
      actions: actions.map((a) => ({ action: a.action, title: a.title })),
      requireInteraction: true,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const chosen = (n.data.actions || []).find((a) => a.action === event.action);
  n.close();
  if (!chosen) {
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
        const open = list.find((c) => c.url.startsWith(self.location.origin));
        if (open) return open.navigate(n.data.url).then((c) => c && c.focus());
        return self.clients.openWindow(n.data.url);
      }),
    );
    return;
  }
  event.waitUntil(
    fetch("/api/push/act", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: chosen.token }) })
      .then((r) => r.json().catch(() => ({})))
      .then((out) =>
        self.registration.showNotification(out.result === "decided" ? `✓ ${chosen.title}` : "Nabloki", {
          body:
            out.result === "decided"
              ? n.body
              : out.result === "stale"
                ? pl(n) ? "Ta sprawa jest już załatwiona albo się zmieniła. Otwórz aplikację." : "Already handled or changed. Open the app."
                : pl(n) ? "Nie udało się. Otwórz aplikację." : "That didn't work. Open the app.",
          tag: n.tag,
          icon: "/icon-192.png",
          data: { url: n.data.url, actions: [] },
        }),
      ),
  );
});
