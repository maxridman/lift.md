/**
 * Builds the RFC 822 message a mailbox sends (ADR-065) with nodemailer's
 * composer: no transport, and no reading of files or addresses named in the
 * content. Header values were cleaned when the message was stored.
 */
import MailComposer from "nodemailer/lib/mail-composer";

/** Carries our own id, in case the provider replaces the Message-ID we chose. */
export const OWN_ID_HEADER = "X-Lift-Message-Id";

export interface MimeInput {
  id: string;
  messageId: string;
  from: { name: string | null; address: string };
  to: readonly string[];
  cc: readonly string[];
  bcc: readonly string[];
  subject: string;
  text: string;
  html: string;
  inReplyTo: string | null;
  references: readonly string[];
  attachments: readonly {
    filename: string;
    content: Buffer;
    contentType: string;
    /** Set for a picture shown inside the text. */
    cid?: string;
  }[];
}

/** The finished message. With `keepBcc` the Bcc recipients stand in its header. */
export async function buildMime(input: MimeInput, keepBcc: boolean): Promise<Buffer> {
  const composer = new MailComposer({
    from: input.from.name
      ? { name: input.from.name, address: input.from.address }
      : input.from.address,
    to: [...input.to],
    cc: [...input.cc],
    bcc: [...input.bcc],
    subject: input.subject,
    text: input.text,
    html: input.html,
    messageId: input.messageId,
    ...(input.inReplyTo ? { inReplyTo: input.inReplyTo } : {}),
    ...(input.references.length > 0 ? { references: [...input.references] } : {}),
    headers: { [OWN_ID_HEADER]: input.id },
    attachments: input.attachments.map((a) => ({
      filename: a.filename,
      content: a.content,
      contentType: a.contentType,
      ...(a.cid ? { cid: a.cid, contentDisposition: "inline" as const } : {}),
    })),
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const node = composer.compile();
  (node as unknown as { keepBcc: boolean }).keepBcc = keepBcc;
  return node.build();
}
