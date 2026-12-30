import type { ActionResult } from "@/platform/action";

import { savePushDeviceAction, syncPushDeviceAction } from "../actions";

/*
 * This browser's side of push notifications (ADR-119): what it can do, turning
 * them on and off here, and keeping the server's copy right on each visit.
 */

/**
 * - `unsupported`: this browser has no push (or the page is inside Telegram);
 * - `ios`: Safari on an iPhone or iPad, where only the Home Screen app may;
 * - `blocked`: the person refused, only the browser's settings can undo it;
 * - `off` and `on`.
 */
export type PushState = "unsupported" | "ios" | "blocked" | "off" | "on";

/** The id of this browser's device on the server; not a secret. */
const DEVICE = "lift.push.device";
const WORKER = "/sw.js";
/** Signing out never waits longer than this for the browser. */
const FORGET_MS = 2000;

const store = {
  get: (): string | null => {
    try {
      return window.localStorage.getItem(DEVICE);
    } catch {
      return null;
    }
  },
  set: (id: string | null) => {
    try {
      if (id) window.localStorage.setItem(DEVICE, id);
      else window.localStorage.removeItem(DEVICE);
    } catch {
      // Private mode: the browser is asked again next time.
    }
  },
};

export const thisDeviceId = (): string | null =>
  typeof window === "undefined" ? null : store.get();

/** The Mini App marks its tab (`m/_field/telegram.ts`); Telegram's browser has no push. */
function inTelegram(): boolean {
  try {
    return (
      window.sessionStorage.getItem("lift.telegram") === "1" ||
      window.location.hash.includes("tgWebAppData=")
    );
  } catch {
    return false;
  }
}

function isIos(): boolean {
  // An iPad says it is a Mac, but Macs have no touch screen.
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

function isInstalled(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

export function isPhone(): boolean {
  return isIos() || /Android/.test(navigator.userAgent);
}

export function pushState(): PushState {
  if (inTelegram()) return "unsupported";
  const able = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  // An iPhone app from the Home Screen that can't has an iOS older than 16.4: no steps help there.
  if (!able) return isIos() && !isInstalled() ? "ios" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && store.get() ? "on" : "off";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const own = subscription.options.applicationServerKey;
  if (!own) return true;
  const bytes = new Uint8Array(own);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

/** The browser's subscription for our key: the one it has, or a new one. */
async function subscribe(publicKey: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register(WORKER, { scope: "/" });
  const { pushManager } = await navigator.serviceWorker.ready;
  const key = keyBytes(publicKey);
  const existing = await pushManager.getSubscription();
  if (existing && sameKey(existing, key)) return existing;
  // Made for keys that were replaced: it can't get our pushes any more.
  await existing?.unsubscribe();
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

function details(subscription: PushSubscription, locale: string) {
  const { keys } = subscription.toJSON();
  return {
    endpoint: subscription.endpoint,
    p256dh: keys?.p256dh ?? "",
    auth: keys?.auth ?? "",
    locale,
  };
}

/** Call it straight from the click: browsers ask the person only then. */
export async function turnOnPush(
  publicKey: string,
  locale: string,
): Promise<{ state: PushState; saved?: ActionResult<{ deviceId: string }> }> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { state: permission === "denied" ? "blocked" : "off" };
  const saved = await savePushDeviceAction(details(await subscribe(publicKey), locale));
  if (!saved.ok) return { state: "off", saved };
  store.set(saved.data.deviceId);
  return { state: "on", saved };
}

/** This browser gets no more pushes; the server's copy is removed by whoever calls this. */
export async function forgetPush(): Promise<void> {
  if (!store.get()) return;
  store.set(null);
  const work = async () => {
    await navigator.clearAppBadge?.();
    const registration = await navigator.serviceWorker?.getRegistration("/");
    await (await registration?.pushManager?.getSubscription())?.unsubscribe();
  };
  await Promise.race([
    work().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, FORGET_MS)),
  ]);
}

/**
 * On each visit: ties this browser to the current session, passes on an
 * address the browser changed by itself, and forgets it here when it was
 * turned off elsewhere.
 */
export async function syncPush(publicKey: string, locale: string): Promise<void> {
  const deviceId = store.get();
  if (!deviceId || pushState() !== "on") return;
  const result = await syncPushDeviceAction({
    deviceId,
    ...details(await subscribe(publicKey), locale),
  });
  if (!result.ok) return;
  if (result.data) store.set(result.data.deviceId);
  else await forgetPush();
}
