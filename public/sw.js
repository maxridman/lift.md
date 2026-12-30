/*
 * The CRM's service worker (ADR-119): shows push notifications and opens the
 * notice a person taps. Nothing else. It has no `fetch` handler and caches
 * nothing, so it can never serve an old page after a deploy.
 *
 * The message is declarative web push JSON (engine/push-message.ts). Safari
 * 18.4 and later shows it by itself; the other browsers come through here.
 */
const ICON = "/icons/icon-192.png";

function read(event) {
  try {
    const { notification } = event.data.json();
    return typeof notification.title === "string" ? notification : null;
  } catch {
    return null;
  }
}

/** Only our own pages: an address from anywhere else opens the start page. */
function ownUrl(value) {
  try {
    const url = new URL(value, self.location.origin);
    return url.origin === self.location.origin ? url.href : `${self.location.origin}/`;
  } catch {
    return `${self.location.origin}/`;
  }
}

async function show(event) {
  // A push must always show something, or the browser takes the permission away.
  const n = read(event) ?? { title: "LIFT.md" };
  const badge = Number(n.app_badge);
  if (n.app_badge !== undefined && Number.isInteger(badge) && self.navigator.setAppBadge) {
    await (badge > 0 ? self.navigator.setAppBadge(badge) : self.navigator.clearAppBadge()).catch(
      () => undefined,
    );
  }
  await self.registration.showNotification(n.title, {
    body: n.body ?? "",
    icon: ICON,
    tag: n.tag ?? "",
    silent: n.silent === true,
    data: { url: ownUrl(n.navigate ?? "/") },
  });
}

/** Opens in a CRM tab that is already there (it asks first about unsaved changes), else in a new one. */
async function open(url) {
  const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const tab = tabs.find((c) => c.focused) ?? tabs[0];
  // A tab this worker doesn't control can't be moved. Try that before the focus: a tap
  // allows one window only, to focus or to open.
  const moved = await tab?.navigate(url).catch(() => null);
  if (moved) await moved.focus();
  else await self.clients.openWindow(url);
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("push", (event) => event.waitUntil(show(event)));
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(open(ownUrl(event.notification.data?.url ?? "/")));
});
