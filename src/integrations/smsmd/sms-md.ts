import { z } from "zod";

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
 * sms.md HTTP API v3 (https://sms.md/developers, Phase 5, ADR-069):
 * `POST https://api.sms.md/v3/messages` with `X-Api-Token`, body
 * `{ from, to, text }`; a 200 answer `{ status: "success", data: { id } }`
 * means the message was accepted (delivery is reported later, not awaited).
 * The host is fixed in code, redirects are refused, and no error message
 * carries the token, the phone number or the text (codes are secrets).
 */
export const SMSMD_ENDPOINT = "https://api.sms.md/v3/messages";

const answerSchema = z.object({
  status: z.literal("success"),
  data: z.object({ id: z.union([z.string(), z.number()]).transform(String) }),
});

export class SmsMdError extends Error {
  constructor(
    readonly status: number,
    /** 4xx other than 408 and 429: a retry will not help (bad token, number, sender). */
    readonly permanent: boolean,
  ) {
    super(`sms.md refused the message (HTTP ${status})`);
    this.name = "SmsMdError";
  }
}

export function createSmsMdSender(
  credentials: SmsCredentials,
  options: { fetch?: typeof fetch; timeoutMs?: number } = {},
): SmsSender {
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  return {
    async send(message: SmsMessage) {
      let response: Response;
      try {
        response = await doFetch(SMSMD_ENDPOINT, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
            "x-api-token": credentials.token,
          },
          body: JSON.stringify({ from: credentials.sender, to: message.to, text: message.text }),
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new SmsMdError(0, false);
      }
      if (!response.ok) {
        await response.body?.cancel();
        const s = response.status;
        throw new SmsMdError(s, s >= 400 && s < 500 && s !== 408 && s !== 429);
      }
      const parsed = answerSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) throw new SmsMdError(502, false);
      return { providerId: parsed.data.data.id };
    },
  };
}
