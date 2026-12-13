/** Structural copies of the notifications SMS port (integrations import no module). */
interface SmsMessage {
  to: string;
  text: string;
}
interface SmsSender {
  send(message: SmsMessage): Promise<{ providerId: string }>;
}
interface SmsCredentials {
  token: string;
  sender: string;
}

/**
 * In-memory SMS gateway for tests (every port has a fake): records what would
 * have been sent, with the sender name it was built with. `fail` makes the
 * next sends throw: `true` like an unreachable provider (retry), "permanent"
 * like a refused token or number (no retry).
 */
export function createFakeSms(): {
  factory: (credentials: SmsCredentials) => SmsSender;
  sent: (SmsMessage & { sender: string })[];
  fail: (on: boolean | "permanent") => void;
} {
  const sent: (SmsMessage & { sender: string })[] = [];
  let failing: boolean | "permanent" = false;
  return {
    sent,
    fail: (on) => {
      failing = on;
    },
    factory: (credentials) => ({
      async send(message) {
        if (failing === "permanent") {
          throw Object.assign(new Error("fake sms refused: 401"), { permanent: true });
        }
        if (failing) throw new Error("fake sms gateway down");
        sent.push({ ...message, sender: credentials.sender });
        return { providerId: `fake-${sent.length}` };
      },
    }),
  };
}
