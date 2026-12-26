import { describe, expect, it, vi } from "vitest";

import { createClaudeAssistant } from "./assistant";
import { ClaudeError } from "./structurer";

const input = {
  system: "rules",
  prompt: "question",
  schema: { type: "object" },
  maxOutputTokens: 100,
};
const usage = { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 3 };
const reply = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));
const make = (fetch: typeof globalThis.fetch, model = "claude-sonnet-5-6") =>
  createClaudeAssistant({ apiKey: "test-key", model, fetch });

describe("createClaudeAssistant", () => {
  it("asks for the schema, caches the rules and returns the last text with its usage", async () => {
    const fetch = reply({
      model: "claude-sonnet-5-6",
      stop_reason: "end_turn",
      content: [
        { type: "thinking", thinking: "" },
        { type: "text", text: '{"a":1}' },
      ],
      usage,
    });
    expect(await make(fetch).ask(input)).toEqual({
      result: { status: "ok", output: { a: 1 } },
      usage: [{ model: "claude-sonnet-5-6", input: 10, cacheWrite: 0, cacheRead: 5, output: 3 }],
    });
    const sent = JSON.parse(fetch.mock.calls[0]![1]!.body as string) as Record<string, unknown>;
    expect(sent).toMatchObject({
      max_tokens: 100,
      system: [{ text: "rules", cache_control: { type: "ephemeral" } }],
      fallbacks: "default",
    });
    expect(sent).not.toHaveProperty("tools");
  });

  it("reports every attempt when another model took over", async () => {
    const fetch = reply({
      model: "claude-sonnet-5",
      stop_reason: "end_turn",
      content: [{ type: "text", text: "{}" }],
      usage: {
        ...usage,
        iterations: [
          { type: "message", model: "claude-sonnet-5-6", ...usage },
          { type: "fallback_message", model: "claude-sonnet-5", ...usage },
        ],
      },
    });
    const { usage: billed } = await make(fetch).ask(input);
    expect(billed.map((u) => u.model)).toEqual(["claude-sonnet-5-6", "claude-sonnet-5"]);
  });

  it.each(["refusal", "max_tokens", "schema_enforcement_failed"])(
    "never reads the text of a turn that stopped with %s, but says what it used",
    async (stop_reason) => {
      const fetch = reply({ stop_reason, content: [{ type: "text", text: "{}" }], usage });
      const out = await make(fetch).ask(input);
      expect(out.result).toEqual({ status: "unusable", reason: stop_reason });
      expect(out.usage).toHaveLength(1);
    },
  );

  it("asks Haiku without the fallback it doesn't have", async () => {
    const fetch = reply({ stop_reason: "end_turn", content: [], usage });
    expect((await make(fetch, "claude-haiku-5-5").ask(input)).result.status).toBe("unusable");
    expect(fetch.mock.calls[0]![1]!.body).not.toContain("fallbacks");
  });

  it("tells a refused request from one that may have been billed", async () => {
    await expect(make(reply({}, 400)).ask(input)).rejects.toMatchObject({ permanent: true });
    await expect(make(reply({}, 529)).ask(input)).rejects.toMatchObject({ permanent: false });
    const cut = vi.fn<typeof fetch>().mockResolvedValue(new Response("{", { status: 200 }));
    const error: unknown = await make(cut)
      .ask(input)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ClaudeError);
  });
});
