import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createSmsMdSender, SMSMD_ENDPOINT, SmsMdError } from "./sms-md";

/** The sms.md adapter against a recorded fetch: request shape, answers, errors without secrets. */
const credentials = { token: randomBytes(16).toString("hex"), sender: "LIFTMD" };
const message = { to: "+37369123456", text: "lift.md sign-in code: 123456." };

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { impl, calls };
}

describe("sms.md sender", () => {
  it("posts from, to and text with the token header and returns the message id", async () => {
    const { impl, calls } = fakeFetch(200, {
      status: "success",
      httpCode: 200,
      data: { id: 4711, to: "+37369123456", cost: "0.30", currency: "MDL" },
    });
    const result = await createSmsMdSender(credentials, { fetch: impl }).send(message);
    expect(result).toEqual({ providerId: "4711" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(SMSMD_ENDPOINT);
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.init.redirect).toBe("error");
    expect((calls[0]!.init.headers as Record<string, string>)["x-api-token"]).toBe(
      credentials.token,
    );
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      from: "LIFTMD",
      to: "+37369123456",
      text: message.text,
    });
  });

  it("marks a refused token as permanent and a rate limit or server error as retryable", async () => {
    for (const [status, permanent] of [
      [401, true],
      [422, true],
      [429, false],
      [503, false],
    ] as const) {
      const { impl } = fakeFetch(status, { status: "error" });
      const error = await createSmsMdSender(credentials, { fetch: impl })
        .send(message)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SmsMdError);
      expect((error as SmsMdError).permanent).toBe(permanent);
    }
  });

  it("never puts the token, the number or the text in an error", async () => {
    for (const impl of [
      fakeFetch(500, "boom").impl,
      fakeFetch(200, "not json").impl,
      (async () => {
        throw new Error(`network down ${credentials.token}`);
      }) as typeof fetch,
    ]) {
      const error = await createSmsMdSender(credentials, { fetch: impl })
        .send(message)
        .catch((e: unknown) => e);
      const text = String((error as Error).message);
      expect(text).not.toContain(credentials.token);
      expect(text).not.toContain("123456");
      expect(text).not.toContain("+37369");
    }
  });
});
