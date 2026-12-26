import { ClaudeError } from "./structurer";

/** Reading a Messages API answer, shared by the adapters whose cost is counted. */
export interface Usage {
  model: string;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const record = (v: unknown) =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : undefined;

/** The tokens of one billed attempt; null when the provider didn't say. */
export function usageOf(raw: unknown, model: string): Usage | null {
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

/** The provider refused the request: nothing was billed. */
export const refusal = (status: number) =>
  new ClaudeError(status, [400, 413, 415, 422].includes(status));
