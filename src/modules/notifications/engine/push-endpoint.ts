import { ECDH } from "node:crypto";

/**
 * Which addresses the worker may send a push to (ADR-119). The browser
 * supplies the address, so only the browser makers' own push services are
 * accepted (SSRF guard). Checked when a device is saved and again on send.
 */
const HOSTS: readonly string[] = ["fcm.googleapis.com"];
const HOST_SUFFIXES: readonly string[] = [
  ".push.services.mozilla.com",
  ".push.apple.com",
  ".notify.windows.com",
];

/** Whether a browser's key is a real point on P-256; anything else fails at every send. */
export function pushKeyValid(p256dh: string): boolean {
  try {
    ECDH.convertKey(p256dh, "prime256v1", "base64url");
    return true;
  } catch {
    return false;
  }
}
export const MAX_ENDPOINT = 1024;

export function pushEndpointAllowed(value: string): boolean {
  if (value.length > MAX_ENDPOINT || !URL.canParse(value)) return false;
  const url = new URL(value);
  // `port` is empty for the default one, so any other port is refused.
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") {
    return false;
  }
  return HOSTS.includes(url.hostname) || HOST_SUFFIXES.some((s) => url.hostname.endsWith(s));
}
