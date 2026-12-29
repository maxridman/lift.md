import { createTransport } from "nodemailer";

/**
 * SMTP adapter for the notifications `Mailer` port (structural: integrations
 * import no module). Mailpit catches everything locally; production SMTP is
 * chosen in Phase 5. Only src/composition imports this file.
 */
export interface SmtpMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  attachments?: readonly { filename: string; content: Uint8Array; contentType: string }[];
}

export function createSmtpMailer(options: { url: string; from: string }): {
  send(message: SmtpMessage): Promise<void>;
  close(): void;
} {
  const url = new URL(options.url);
  const local = ["localhost", "127.0.0.1", "mailpit"].includes(url.hostname);
  const secure = url.protocol === "smtps:";
  const transport = createTransport({
    host: url.hostname,
    port: Number(url.port) || (secure ? 465 : 587),
    secure,
    ...(url.username
      ? { auth: { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } }
      : {}),
    // Below the 120 s job expiry, so a hung server fails the attempt instead of the lock outliving it.
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    // Links in auth emails never travel in clear text, except to a local catcher.
    requireTLS: !secure && !local,
  });
  return {
    async send(message) {
      const info = await transport.sendMail({
        from: options.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        ...(message.attachments?.length
          ? {
              attachments: message.attachments.map((a) => ({
                filename: a.filename,
                content: Buffer.from(a.content),
                contentType: a.contentType,
              })),
            }
          : {}),
      });
      if (info.rejected.length > 0) throw new Error("smtp rejected the recipient");
    },
    close: () => transport.close(),
  };
}
