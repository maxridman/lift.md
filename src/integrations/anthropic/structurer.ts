/**
 * Claude adapter for the telegram-intake `FieldReportStructurer` port
 * (structural; M5 phase 6, ADR-063). One Messages API call with Node fetch
 * (no SDK, as approved in the M5 plan): structured outputs force the answer
 * into the module's JSON schema, the module validates it again with Zod,
 * and the model has no tools. Refusals fall back server-side to another
 * model; a final refusal or a cut-off answer is "unusable", not an error.
 */
export interface ClaudeOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export const API_VERSION = "2026-10-21";
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export class ClaudeError extends Error {
  constructor(
    readonly status: number,
    /** 400, 413, 415 or 422: the same request won't work on a retry. */
    readonly permanent: boolean,
  ) {
    super(`Anthropic Messages API answered ${status}`);
  }
}

type Result = { status: "ok"; output: unknown } | { status: "unusable"; reason: string };

export function createClaudeStructurer(options: ClaudeOptions) {
  const model = options.model ?? "claude-sonnet-5-5";
  const url = `${(options.baseUrl ?? "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`;
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 120_000;

  return {
    model,
    async structure(input: {
      system: string;
      report: string;
      schema: Record<string, unknown>;
    }): Promise<Result> {
      const response = await doFetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": options.apiKey,
          "anthropic-version": API_VERSION,
          "anthropic-beta": FALLBACK_BETA,
        },
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          system: input.system,
          messages: [{ role: "user", content: input.report }],
          // Sorting a short report needs little thinking.
          output_config: { effort: "low", format: { type: "json_schema", schema: input.schema } },
          fallbacks: "default",
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        // Only the input itself can be wrong for good; auth and quota errors are retried.
        const permanent = [400, 413, 415, 422].includes(response.status);
        throw new ClaudeError(response.status, permanent);
      }
      let body: { stop_reason?: unknown; content?: { type?: unknown; text?: unknown }[] };
      try {
        body = (await response.json()) as typeof body;
      } catch {
        throw new ClaudeError(502, false);
      }
      if (body.stop_reason === "refusal") return { status: "unusable", reason: "refusal" };
      if (body.stop_reason === "max_tokens") return { status: "unusable", reason: "max_tokens" };
      const text = (body.content ?? []).find((b) => b.type === "text")?.text;
      if (typeof text !== "string") return { status: "unusable", reason: "no_text" };
      try {
        return { status: "ok", output: JSON.parse(text) as unknown };
      } catch {
        return { status: "unusable", reason: "not_json" };
      }
    },
  };
}
