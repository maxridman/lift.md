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
  /** Where replies go (document emails: the company's address, M8). */
  replyTo?: string;
  attachments?: readonly MailAttachment[];
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
