/** Fake for the notifications `PushGateway` port: records pushes; answers can be set per address. */
interface FakePush {
  endpoint: string;
  message: { web_push: number; notification: Record<string, unknown> };
  urgency: "normal" | "high";
}

export function createFakePush() {
  const sent: FakePush[] = [];
  const answers = new Map<string, "gone" | "refused" | "busy">();
  return {
    sent,
    /** What the next and later pushes to this address get instead of being taken. */
    answers,
    async send(
      target: { endpoint: string; p256dh: string; auth: string },
      payload: string,
      options: { ttlSeconds: number; urgency: "normal" | "high" },
    ) {
      const answer = answers.get(target.endpoint);
      if (answer === "busy") throw new Error("push service answered HTTP 503");
      if (answer === "gone") return { outcome: "gone" as const };
      if (answer === "refused") return { outcome: "refused" as const, status: 413 };
      sent.push({
        endpoint: target.endpoint,
        message: JSON.parse(payload) as FakePush["message"],
        urgency: options.urgency,
      });
      return { outcome: "sent" as const };
    },
  };
}
