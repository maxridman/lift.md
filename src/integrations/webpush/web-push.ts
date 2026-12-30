import { sendNotification } from "web-push";

/** Structural copies of the notifications push port (integrations import no module). */
interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}
type PushAnswer =
  { outcome: "sent" } | { outcome: "gone" } | { outcome: "refused"; status: number };
interface PushGateway {
  send(
    target: PushTarget,
    payload: string,
    options: { ttlSeconds: number; urgency: "normal" | "high" },
  ): Promise<PushAnswer>;
}

type Send = typeof sendNotification;

/**
 * The browser makers' push services (ADR-119), through the `web-push`
 * library: it signs each request with our VAPID keys and encrypts the
 * message for the one browser (RFC 8291). Node's `https` follows no
 * redirects. The caller has checked the address. Errors carry a status only:
 * the library's own ones hold the address, which is a secret.
 */
const TIMEOUT_MS = 10_000;
const GONE = new Set([404, 410]);

export class PushServiceError extends Error {
  constructor(readonly status: number | null) {
    super(status ? `push service answered HTTP ${status}` : "push service not reached");
    this.name = "PushServiceError";
  }
}

function statusOf(error: unknown): number | null {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status : null;
}

export function createWebPushGateway(
  keys: { publicKey: string; privateKey: string; subject: string },
  options: { send?: Send; timeoutMs?: number } = {},
): PushGateway {
  const send = options.send ?? sendNotification;
  const timeout = options.timeoutMs ?? TIMEOUT_MS;
  return {
    async send(target, payload, { ttlSeconds, urgency }) {
      try {
        await send(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          payload,
          { vapidDetails: keys, TTL: ttlSeconds, urgency, timeout },
        );
        return { outcome: "sent" };
      } catch (error) {
        const status = statusOf(error);
        if (status !== null && GONE.has(status)) return { outcome: "gone" };
        // 3xx is refused too: a push service has no reason to send us elsewhere.
        if (status !== null && status < 500 && status !== 429 && status !== 408) {
          return { outcome: "refused", status };
        }
        throw new PushServiceError(status);
      }
    },
  };
}
