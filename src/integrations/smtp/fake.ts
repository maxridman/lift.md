import type { SmtpMessage } from "./smtp-mailer";

/** Fake for the notifications `Mailer` port: captures messages; `failNext(n)` makes the next n sends throw. */
export function createFakeMailer(): {
  sent: SmtpMessage[];
  send(message: SmtpMessage): Promise<void>;
  failNext(count: number): void;
} {
  let failures = 0;
  const sent: SmtpMessage[] = [];
  return {
    sent,
    failNext(count) {
      failures = count;
    },
    async send(message) {
      if (failures > 0) {
        failures -= 1;
        throw new Error("smtp unavailable");
      }
      sent.push(message);
    },
  };
}
