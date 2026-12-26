import { record, refusal, str, type Usage, usageOf } from "./messages";
import { API_VERSION } from "./structurer";

/**
 * Claude adapter for procurement's `PartFinder` port (structural; ADR-108).
 * One Messages API call with the provider's own web search tool: the CRM
 * itself opens no marketplace. Only the pages the search returned and the
 * passages the provider quotes from them come back; the model's own words
 * don't. The basic tool version is used: it runs no code on the results.
 */
export interface ClaudeWebSearchOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

interface Source {
  url: string;
  title: string;
  quotes: string[];
}
interface Reply {
  result: { status: "ok"; sources: Source[] } | { status: "unusable"; reason: string };
  usage: Usage[];
  /** Billed web searches. */
  searches: number;
}

/** Pages found before a turn was cut short are as real as any other. */
const READABLE_STOPS = ["end_turn", "max_tokens", "pause_turn"];

const listOf = (v: unknown) =>
  Array.isArray(v) ? v.map(record).filter((entry) => entry !== undefined) : [];

function sourcesOf(blocks: readonly Record<string, unknown>[]): Source[] {
  const found = new Map<string, Source>();
  const add = (entry: Record<string, unknown>, quotes: string[]) => {
    const url = str(entry.url);
    if (!url) return;
    const known = found.get(url);
    found.set(url, {
      url,
      title: known?.title || str(entry.title),
      quotes: [...(known?.quotes ?? []), ...quotes],
    });
  };
  for (const block of blocks) {
    if (block.type === "web_search_tool_result") {
      for (const page of listOf(block.content)) add(page, []);
    }
    if (block.type === "text") {
      for (const c of listOf(block.citations)) {
        if (c.type === "web_search_result_location") add(c, [str(c.cited_text)].filter(Boolean));
      }
    }
  }
  return [...found.values()];
}

function resultOf(body: Record<string, unknown>): Reply["result"] {
  const stop = str(body.stop_reason);
  if (!READABLE_STOPS.includes(stop))
    return { status: "unusable", reason: stop || "no_stop_reason" };
  const blocks = listOf(body.content);
  const answers = blocks.filter((b) => b.type === "web_search_tool_result");
  if (answers.length === 0) return { status: "unusable", reason: "no_search" };
  // A failed search answers one error object in place of the list.
  if (!answers.some((b) => Array.isArray(b.content))) {
    return { status: "unusable", reason: str(record(answers[0]?.content)?.error_code) || "failed" };
  }
  return { status: "ok", sources: sourcesOf(blocks) };
}

export function createClaudeWebSearch(options: ClaudeWebSearchOptions) {
  const { model } = options;
  const url = `${(options.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`;
  const doFetch = options.fetch ?? fetch;
  return {
    model,
    async search(input: {
      system: string;
      prompt: string;
      maxSearches: number;
      maxOutputTokens: number;
    }): Promise<Reply> {
      const response = await doFetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": options.apiKey,
          "anthropic-version": API_VERSION,
        },
        body: JSON.stringify({
          model,
          max_tokens: input.maxOutputTokens,
          system: input.system,
          messages: [{ role: "user", content: input.prompt }],
          tools: [{ type: "web_search_20250305", name: "web_search", max_uses: input.maxSearches }],
          output_config: { effort: "low" },
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 150_000),
      });
      if (!response.ok) throw refusal(response.status);
      // An answer that can't be read may still be billed: no ClaudeError, so its cost stays reserved.
      const body = record(await response.json());
      if (!body || Array.isArray(body))
        throw new Error("Anthropic Messages API answered no object");
      const usage = usageOf(body.usage, str(body.model) || model);
      const searches = record(record(body.usage)?.server_tool_use)?.web_search_requests;
      return {
        result: resultOf(body),
        usage: usage ? [usage] : [],
        searches: typeof searches === "number" && searches > 0 ? searches : 0,
      };
    },
  };
}
