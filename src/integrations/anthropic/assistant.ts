import { API_VERSION, ClaudeError } from "./structurer";

/**
 * Claude adapter for the assistant's `AssistantModel` port (structural;
 * ADR-105). One Messages API call with Node fetch, no SDK (ADR-063): the
 * answer is forced into a JSON schema and there are no tools. The system text
 * is marked for the provider's cache, since the article list repeats. Unlike
 * the report sorter it also returns what every billed attempt used.
 */
export interface ClaudeAssistantOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

interface Usage {
  model: string;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}
interface Reply {
  result: { status: "ok"; output: unknown } | { status: "unusable"; reason: string };
  usage: Usage[];
}

const FALLBACK_BETA = "server-side-fallback-2026-07-01";
/** Haiku has no server-side fallback after a refusal. */
const hasFallback = (model: string) => !model.startsWith("claude-haiku");

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const record = (v: unknown) =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : undefined;

function usageOf(raw: unknown, model: string): Usage | null {
  const u = record(raw);
  if (!u || typeof u.input_tokens !== "number") return null;
  return {
    model: str(u.model) || model,
    input: num(u.input_tokens),
    cacheWrite: num(u.cache_creation_input_tokens),
    cacheRead: num(u.cache_read_input_tokens),
    output: num(u.output_tokens),
  };
}

/** Every attempt when a fallback ran (`usage.iterations`), else the one call. */
function attempts(raw: unknown, model: string): Usage[] {
  const iterations = record(raw)?.iterations;
  const list = Array.isArray(iterations) && iterations.length > 0 ? iterations : [raw];
  return list.flatMap((entry) => usageOf(entry, model) ?? []);
}

function resultOf(body: Record<string, unknown>): Reply["result"] {
  // Anything but a finished turn can hold a cut-off or refused answer.
  if (body.stop_reason !== "end_turn") {
    return { status: "unusable", reason: str(body.stop_reason) || "no_stop_reason" };
  }
  const blocks = Array.isArray(body.content) ? body.content : [];
  const text = blocks.map(record).findLast((b) => b?.type === "text")?.text;
  if (typeof text !== "string") return { status: "unusable", reason: "no_text" };
  try {
    return { status: "ok", output: JSON.parse(text) as unknown };
  } catch {
    return { status: "unusable", reason: "not_json" };
  }
}

export function createClaudeAssistant(options: ClaudeAssistantOptions) {
  const { model } = options;
  const url = `${(options.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`;
  const doFetch = options.fetch ?? fetch;
  const fallback = hasFallback(model);
  return {
    model,
    async ask(input: {
      system: string;
      prompt: string;
      schema: Readonly<Record<string, unknown>>;
      maxOutputTokens: number;
    }): Promise<Reply> {
      const response = await doFetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": options.apiKey,
          "anthropic-version": API_VERSION,
          ...(fallback ? { "anthropic-beta": FALLBACK_BETA } : {}),
        },
        body: JSON.stringify({
          model,
          max_tokens: input.maxOutputTokens,
          system: [{ type: "text", text: input.system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: input.prompt }],
          output_config: { effort: "low", format: { type: "json_schema", schema: input.schema } },
          ...(fallback ? { fallbacks: "default" } : {}),
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
      });
      if (!response.ok) {
        throw new ClaudeError(response.status, [400, 413, 415, 422].includes(response.status));
      }
      // An answer that can't be read may still be billed: no ClaudeError, so its cost stays reserved.
      const body = record(await response.json());
      if (!body) throw new Error("Anthropic Messages API answered no object");
      return { result: resultOf(body), usage: attempts(body.usage, str(body.model) || model) };
    },
  };
}
