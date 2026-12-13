import { describe, expect, it } from "vitest";

import { API_VERSION, ClaudeError, createClaudeStructurer } from "./structurer";

/** A Messages API answer shaped like the real one with structured outputs. */
function recorded(over: Record<string, unknown> = {}) {
  return {
    id: "msg_fixture",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-5-5",
    stop_reason: "end_turn",
    content: [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: JSON.stringify({ items: [{ kind: "other", summary: "Ok" }] }) },
    ],
    usage: { input_tokens: 400, output_tokens: 40 },
    ...over,
  };
}

function recorder(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const doFetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, doFetch };
}

const input = { system: "sys", report: "<report>x</report>", schema: { type: "object" } };

describe("Claude structurer adapter", () => {
  it("sends the schema as structured output, no tools, with refusal fallbacks", async () => {
    const { calls, doFetch } = recorder(200, recorded());
    const result = await createClaudeStructurer({ apiKey: "test-key", fetch: doFetch }).structure(
      input,
    );
    expect(result).toEqual({ status: "ok", output: { items: [{ kind: "other", summary: "Ok" }] } });
    const headers = new Headers(calls[0]!.init.headers);
    expect(calls[0]!.url).toBe("https://api.anthropic.com/v1/messages");
    expect(headers.get("x-api-key")).toBe("test-key");
    expect(headers.get("anthropic-version")).toBe(API_VERSION);
    expect(headers.get("anthropic-beta")).toBe("server-side-fallback-2026-07-01");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({
      model: "claude-sonnet-5-5",
      system: "sys",
      messages: [{ role: "user", content: "<report>x</report>" }],
      output_config: { format: { type: "json_schema", schema: { type: "object" } } },
      fallbacks: "default",
    });
    expect(body.tools).toBeUndefined();
  });

  it("takes the model from options", async () => {
    const { calls, doFetch } = recorder(200, recorded());
    await createClaudeStructurer({
      apiKey: "k",
      model: "claude-opus-5-5",
      fetch: doFetch,
    }).structure(input);
    expect(JSON.parse(String(calls[0]!.init.body)).model).toBe("claude-opus-5-5");
  });

  it("answers unusable for a refusal, a cut-off answer or text that is not JSON", async () => {
    const cases = [
      [recorded({ stop_reason: "refusal", content: [] }), "refusal"],
      [recorded({ stop_reason: "max_tokens" }), "max_tokens"],
      [recorded({ content: [{ type: "text", text: "Sure! Here it is" }] }), "not_json"],
      [recorded({ content: [] }), "no_text"],
    ] as const;
    for (const [body, reason] of cases) {
      const { doFetch } = recorder(200, body);
      expect(
        await createClaudeStructurer({ apiKey: "k", fetch: doFetch }).structure(input),
      ).toEqual({
        status: "unusable",
        reason,
      });
    }
  });

  it("throws retryable errors for 429, 529, 5xx and auth, permanent for a bad request", async () => {
    for (const [status, permanent] of [
      [429, false],
      [529, false],
      [500, false],
      [401, false],
      [403, false],
      [400, true],
    ] as const) {
      const { doFetch } = recorder(status, { type: "error" });
      const error = await createClaudeStructurer({ apiKey: "k", fetch: doFetch })
        .structure(input)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ClaudeError);
      expect((error as ClaudeError).permanent).toBe(permanent);
    }
  });

  it("retries a 200 whose body is not JSON", async () => {
    const doFetch = (async () => new Response("<html>", { status: 200 })) as typeof fetch;
    await expect(
      createClaudeStructurer({ apiKey: "k", fetch: doFetch }).structure(input),
    ).rejects.toMatchObject({ permanent: false });
  });
});
