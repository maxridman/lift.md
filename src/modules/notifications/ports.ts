/**
 * Ports of the notifications module (docs/ARCHITECTURE.md section 3.7).
 * src/composition wires the SMTP adapter; tests pass a fake.
 */
export interface MailAttachment {
  filename: string;
  content: Uint8Array;
  contentType: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  /** The same message as HTML; mail programs that show no HTML use `text`. */
  html?: string;
  /** Where replies go (document emails: the company's address, M8). */
  replyTo?: string;
  attachments?: readonly MailAttachment[];
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** One text message (Phase 5: sign-in codes and password links, ADR-069). */
export interface SmsMessage {
  /** E.164, e.g. +37369123456. */
  to: string;
  text: string;
}

export interface SmsSender {
  /** Resolves once the provider accepted the message; `providerId` is its message id. */
  send(message: SmsMessage): Promise<{ providerId: string }>;
}

/** The provider account entered under Admin, SMS (token sealed, sender name in meta). */
export interface SmsCredentials {
  token: string;
  sender: string;
}

/** Builds a sender from the stored credentials at send time; src/composition wires sms.md. */
export type SmsGatewayFactory = (credentials: SmsCredentials) => SmsSender;

/** Where one device's pushes go, as its browser gave it (ADR-119). All secrets. */
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * `gone`: the device no longer takes pushes (404, 410) and is removed;
 * `refused`: this push will never be accepted, a retry does not help.
 */
export type PushAnswer =
  { outcome: "sent" } | { outcome: "gone" } | { outcome: "refused"; status: number };

export interface PushGateway {
  /** Throws when a retry can help (network, 429, 5xx); the error names no address. */
  send(
    target: PushTarget,
    payload: string,
    options: { ttlSeconds: number; urgency: "normal" | "high" },
  ): Promise<PushAnswer>;
}
