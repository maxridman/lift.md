/**
 * Ports of the notifications module (docs/ARCHITECTURE.md section 3.7).
 * src/composition wires the SMTP adapter; tests pass a fake.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
