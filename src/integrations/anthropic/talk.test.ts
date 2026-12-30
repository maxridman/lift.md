import { describe, expect, it, vi } from "vitest";

import { ClaudeError } from "./structurer";
import { createClaudeTalker } from "./talk";

const start = {
  type: "message_start",
  message: { model: "claude-haiku-5-5", usage: { input_tokens: 10, output_tokens: 1 } },
};
const sse = (events: object[], size = 7) => {
  const bytes = new TextEncoder().encode(
    events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join(""),
  );
  // Cut anywhere, as a network does, also inside a letter.
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
};
const reply = (events: object[], status = 200) =>
  vi.fn<typeof fetch>().mockResolvedValue(new Response(sse(events), { status }));
const request = (over = {}) => ({
  model: "claude-haiku-5-5",
  system: "rules",
  messages: [{ role: "user" as const, content: "Алло" }],
  tools: [{ name: "find_client", description: "d", input_schema: {} }],
  allowTools: true,
  maxOutputTokens: 100,
  signal: new AbortController().signal,
  ...over,
});
const run = async (fetch: typeof globalThis.fetch, over = {}) => {
  const events = [];
  for await (const e of createClaudeTalker({ apiKey: "test-key", fetch }).stream(request(over))) {
    events.push(e);
  }
  return events;
};
const block = (index: number, content_block: object, ...deltas: object[]) => [
  { type: "content_block_start", index, content_block },
  ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })),
  { type: "content_block_stop", index },
];
const end = (stop_reason: string) => [
  { type: "message_delta", delta: { stop_reason }, usage: { output_tokens: 20 } },
  { type: "message_stop" },
];

describe("createClaudeTalker", () => {
  it("gives the words as they come, then the whole answer and its cost", async () => {
    const fetch = reply([
      start,
      { type: "ping" },
      ...block(
        0,
        { type: "text", text: "" },
        { type: "text_delta", text: "Да, " },
        { type: "text_delta", text: "оплатил." },
      ),
      ...end("end_turn"),
    ]);
    const events = await run(fetch);
    const usage = { model: "claude-haiku-5-5", input: 10, cacheWrite: 0, cacheRead: 0 };
    expect(events).toEqual([
      { type: "usage", usage: { ...usage, output: 1 } },
      { type: "text", text: "Да, " },
      { type: "text", text: "оплатил." },
      { type: "usage", usage: { ...usage, output: 20 } },
      {
        type: "done",
        stop: "end_turn",
        content: [{ type: "text", text: "Да, оплатил." }],
        calls: [],
      },
    ]);
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toMatchObject({
      stream: true,
      system: [{ cache_control: { type: "ephemeral" } }],
      tool_choice: { type: "auto" },
      output_config: { effort: "low" },
    });
  });

  it("returns thinking and tool blocks whole, to send back unchanged", async () => {
    const thinking = { type: "thinking", thinking: "", signature: "" };
    const tool = { type: "tool_use", id: "t1", name: "find_client", input: {} };
    const events = await run(
      reply([
        start,
        ...block(0, thinking, { type: "signature_delta", signature: "sig" }),
        ...block(
          1,
          tool,
          { type: "input_json_delta", partial_json: '{"name":' },
          { type: "input_json_delta", partial_json: '"Vila"}' },
        ),
        ...block(2, { ...tool, id: "t2", name: "debtors" }),
        ...end("tool_use"),
      ]),
    );
    expect(events.at(-1)).toEqual({
      type: "done",
      stop: "tool_use",
      content: [
        { ...thinking, signature: "sig" },
        { ...tool, input: { name: "Vila" } },
        { ...tool, id: "t2", name: "debtors", input: {} },
      ],
      calls: [
        { id: "t1", name: "find_client", input: { name: "Vila" } },
        { id: "t2", name: "debtors", input: {} },
      ],
    });
  });

  it("asks for no tools on the last step", async () => {
    const fetch = reply([start, ...end("refusal")]);
    expect((await run(fetch, { allowTools: false })).at(-1)).toMatchObject({ stop: "refusal" });
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toMatchObject({
      tool_choice: { type: "none" },
    });
  });

  it("fails on a refused request, an error in the stream and a stream that ends early", async () => {
    await expect(run(reply([], 529))).rejects.toBeInstanceOf(ClaudeError);
    const broken = { type: "error", error: { type: "overloaded_error" } };
    await expect(run(reply([start, broken]))).rejects.toThrow("overloaded_error");
    await expect(run(reply([start]))).rejects.toThrow("ended early");
  });
});
