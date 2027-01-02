import { record, refusal, str, type Usage, usageOf } from "./messages";
import { API_VERSION } from "./structurer";

/**
 * Claude adapter for the secretary's `TalkModel` port (structural; ADR-123):
 * one streamed Messages API request with Node fetch, no SDK (ADR-063). The
 * caller hears the words as they are written. Blocks come back exactly as
 * they arrived, thinking included, because a later step of the same answer
 * has to send them back unchanged. The rules and the tools are cached.
 */
export interface ClaudeTalkerOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

interface TalkRequest {
  model: string;
  system: string;
  messages: readonly { role: "user" | "assistant" | "system"; content: unknown }[];
  tools: readonly { name: string; description: string; input_schema: unknown }[];
  allowTools: boolean;
  maxOutputTokens: number;
  signal: AbortSignal;
}
type Block = Record<string, unknown>;
type Stop = "end_turn" | "tool_use" | "refusal" | "max_tokens" | "other";
type TalkEvent =
  | { type: "usage"; usage: Usage }
  | { type: "text"; text: string }
  | {
      type: "done";
      stop: Stop;
      content: Block[];
      calls: { id: string; name: string; input: unknown }[];
    };

/** An answer is a few sentences; a stream far past that is not one. */
const MAX_STREAM_CHARS = 2_000_000;
const STOPS: readonly string[] = ["end_turn", "tool_use", "refusal", "max_tokens"];

/** The `data:` payloads of a server-sent event stream. */
async function* eventsOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Block> {
  const decoder = new TextDecoder();
  let rest = "";
  let size = 0;
  for await (const bytes of body) {
    const chunk = decoder.decode(bytes, { stream: true });
    size += chunk.length;
    if (size > MAX_STREAM_CHARS) throw new Error("Anthropic stream is too long");
    const lines = (rest + chunk).split(/\r?\n/);
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = record(JSON.parse(line.slice(5)) as unknown);
      if (data) yield data;
    }
  }
}

/** Adds one delta to its block. */
function grown(block: Block, delta: Block): Block {
  switch (delta.type) {
    case "text_delta":
      return { ...block, text: str(block.text) + str(delta.text) };
    case "thinking_delta":
      return { ...block, thinking: str(block.thinking) + str(delta.thinking) };
    case "signature_delta":
      return { ...block, signature: str(block.signature) + str(delta.signature) };
    default:
      return block;
  }
}

/** A tool's input arrives as pieces of JSON; empty means no arguments. */
function withInput(block: Block, json: string): Block {
  if (block.type !== "tool_use") return block;
  return { ...block, input: json ? (JSON.parse(json) as unknown) : {} };
}

async function* read(body: ReadableStream<Uint8Array>, model: string): AsyncGenerator<TalkEvent> {
  const blocks = new Map<number, Block>();
  const inputs = new Map<number, string>();
  let first: Block = {};
  let served = model;
  let stop: Stop = "other";
  for await (const event of eventsOf(body)) {
    const index = Number(event.index);
    if (event.type === "message_start") {
      const message = record(event.message);
      served = str(message?.model) || model;
      first = record(message?.usage) ?? {};
      const usage = usageOf(first, served);
      if (usage) yield { type: "usage", usage };
    } else if (event.type === "content_block_start") {
      blocks.set(index, record(event.content_block) ?? {});
    } else if (event.type === "content_block_delta") {
      const delta = record(event.delta) ?? {};
      if (delta.type === "input_json_delta") {
        inputs.set(index, (inputs.get(index) ?? "") + str(delta.partial_json));
      } else {
        blocks.set(index, grown(blocks.get(index) ?? {}, delta));
        if (delta.type === "text_delta") yield { type: "text", text: str(delta.text) };
      }
    } else if (event.type === "message_delta") {
      const reason = str(record(event.delta)?.stop_reason);
      stop = STOPS.includes(reason) ? (reason as Stop) : "other";
      const usage = usageOf({ ...first, ...record(event.usage) }, served);
      if (usage) yield { type: "usage", usage };
    } else if (event.type === "message_stop") {
      const content = [...blocks]
        .sort(([a], [b]) => a - b)
        // A cut-off answer can hold half a tool input: it is never run or sent back.
        .map(([i, block]) => (stop === "tool_use" ? withInput(block, inputs.get(i) ?? "") : block));
      const calls = content
        .filter((b) => b.type === "tool_use")
        .map((b) => ({ id: str(b.id), name: str(b.name), input: b.input }));
      yield { type: "done", stop, content, calls };
      return;
    } else if (event.type === "error") {
      throw new Error(`Anthropic stream failed: ${str(record(event.error)?.type)}`);
    }
  }
  throw new Error("Anthropic stream ended early");
}

export function createClaudeTalker(options: ClaudeTalkerOptions) {
  const url = `${(options.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`;
  const doFetch = options.fetch ?? fetch;
  return {
    async *stream(request: TalkRequest): AsyncGenerator<TalkEvent> {
      const response = await doFetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": options.apiKey,
          "anthropic-version": API_VERSION,
        },
        body: JSON.stringify({
          model: request.model,
          max_tokens: request.maxOutputTokens,
          stream: true,
          // The tools come before the rules, so this one mark caches both.
          system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
          tools: request.tools,
          tool_choice: { type: request.allowTools ? "auto" : "none" },
          messages: request.messages,
          output_config: { effort: "low" },
        }),
        signal: request.signal,
      });
      if (!response.ok) throw refusal(response.status);
      if (!response.body) throw new Error("Anthropic Messages API answered no stream");
      yield* read(response.body, request.model);
    },
  };
}
