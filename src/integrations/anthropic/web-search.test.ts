import { describe, expect, it, vi } from "vitest";

import { ClaudeError } from "./structurer";
import { createClaudeWebSearch } from "./web-search";

const input = { system: "rules", prompt: "part", maxSearches: 5, maxOutputTokens: 100 };
const usage = {
  input_tokens: 900,
  cache_creation_input_tokens: 20,
  output_tokens: 30,
  server_tool_use: { web_search_requests: 2 },
};
const reply = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));
const make = (fetch: typeof globalThis.fetch) =>
  createClaudeWebSearch({ apiKey: "test-key", model: "claude-sonnet-5-6", fetch });
const results = (...urls: string[]) => ({
  type: "web_search_tool_result",
  content: urls.map((url) => ({
    type: "web_search_result",
    url,
    title: `T ${url}`,
    encrypted_content: "x",
  })),
});
const failed = (error_code: string) => ({
  type: "web_search_tool_result",
  content: { type: "web_search_tool_result_error", error_code },
});
const cited = (url: string, cited_text: string) => ({
  type: "text",
  text: "said",
  citations: [{ type: "web_search_result_location", url, title: `T ${url}`, cited_text }],
});

describe("createClaudeWebSearch", () => {
  it("returns the pages found with what was quoted from them, and what it used", async () => {
    const fetch = reply({
      model: "claude-sonnet-5-6",
      stop_reason: "end_turn",
      content: [
        { type: "server_tool_use", name: "web_search", input: { query: "q" } },
        results("https://a.com", "https://b.com"),
        cited("https://a.com", "US$ 5"),
        cited("https://a.com", "MOQ 2"),
        { type: "text", text: "no citation" },
      ],
      usage,
    });
    expect(await make(fetch).search(input)).toEqual({
      result: {
        status: "ok",
        sources: [
          { url: "https://a.com", title: "T https://a.com", quotes: ["US$ 5", "MOQ 2"] },
          { url: "https://b.com", title: "T https://b.com", quotes: [] },
        ],
      },
      usage: [{ model: "claude-sonnet-5-6", input: 900, cacheWrite: 20, cacheRead: 0, output: 30 }],
      searches: 2,
    });
    const sent = JSON.parse(fetch.mock.calls[0]![1]!.body as string) as Record<string, unknown>;
    expect(sent.tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 5 }]);
    expect(sent.messages).toEqual([{ role: "user", content: "part" }]);
    expect(sent).not.toHaveProperty("fallbacks");
  });

  it.each(["max_tokens", "pause_turn"])(
    "keeps pages found before a %s stop",
    async (stop_reason) => {
      const out = await make(
        reply({ stop_reason, content: [results("https://a.com")], usage }),
      ).search(input);
      expect(out.result).toMatchObject({ status: "ok", sources: [{ url: "https://a.com" }] });
    },
  );

  it("uses nothing of a refused turn", async () => {
    const body = { stop_reason: "refusal", content: [results("https://a.com")], usage };
    expect((await make(reply(body)).search(input)).result).toEqual({
      status: "unusable",
      reason: "refusal",
    });
  });

  it("tells a failed search from one that found nothing", async () => {
    const run = async (...content: unknown[]) =>
      (await make(reply({ stop_reason: "end_turn", content, usage })).search(input)).result;
    expect(await run(results())).toEqual({ status: "ok", sources: [] });
    expect(await run(failed("unavailable"))).toEqual({ status: "unusable", reason: "unavailable" });
    expect(await run(failed("unavailable"), results("https://a.com"))).toMatchObject({
      status: "ok",
    });
    // The model never searched: its words alone are no evidence.
    expect(await run({ type: "text", text: "It costs $5" })).toEqual({
      status: "unusable",
      reason: "no_search",
    });
  });

  it("throws the provider's refusal with whether a retry helps", async () => {
    await expect(make(reply({}, 400)).search(input)).rejects.toMatchObject({ permanent: true });
    await expect(make(reply({}, 529)).search(input)).rejects.toMatchObject({ permanent: false });
    const cut = vi.fn<typeof fetch>().mockResolvedValue(new Response("[]", { status: 200 }));
    const error: unknown = await make(cut)
      .search(input)
      .catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(ClaudeError);
  });
});
