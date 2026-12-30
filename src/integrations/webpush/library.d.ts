/**
 * The part of `web-push` 4 we use (ADR-119). The published types are for
 * version 3 and the package ships none of its own.
 */
declare module "web-push" {
  interface SendOptions {
    vapidDetails: { subject: string; publicKey: string; privateKey: string };
    TTL: number;
    urgency: "very-low" | "low" | "normal" | "high";
    /** Milliseconds without traffic. */
    timeout: number;
  }
  interface BrowserSubscription {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }
  /** Rejects with an error that has `statusCode` when the service refused. */
  export function sendNotification(
    subscription: BrowserSubscription,
    payload: string,
    options: SendOptions,
  ): Promise<{ statusCode: number }>;
  /** The request `sendNotification` would make, without making it. */
  export function generateRequestDetails(
    subscription: BrowserSubscription,
    payload: string,
    options: SendOptions,
  ): { endpoint: string; headers: Record<string, string | number>; body: Buffer };
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
}
