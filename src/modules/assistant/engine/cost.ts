/**
 * What a model call costs (ADR-105, plan section 9), pure. Prices are whole
 * nano-dollars per token, so nothing is a float; a cost is whole
 * micro-dollars, rounded up. Source: the Claude price page, 2026-12-25.
 */
export interface TokenPrices {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

const SONNET: TokenPrices = { input: 2000, cacheWrite: 2500, cacheRead: 100, output: 10_000 };
const SONNET_5: TokenPrices = { ...SONNET, cacheRead: 200 };
/** Prompts up to 100,000 tokens; ours stay far below (see `promptCeiling`). */
const HAIKU: TokenPrices = { input: 100, cacheWrite: 125, cacheRead: 10, output: 500 };
const OPUS: TokenPrices = { input: 4000, cacheWrite: 5000, cacheRead: 200, output: 20_000 };

export const MODEL_PRICES: Readonly<Record<string, TokenPrices>> = {
  "claude-sonnet-5-6": SONNET,
  "claude-sonnet-5-5": SONNET,
  "claude-sonnet-5": SONNET_5,
  "claude-haiku-5-5": HAIKU,
  "claude-opus-5-6": OPUS,
  "claude-opus-5-5": OPUS,
};

/** Tokens of one billed attempt, as the provider reports them. */
export interface AttemptUsage {
  model: string;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

const pricesOf = (model: string): TokenPrices | undefined =>
  Object.hasOwn(MODEL_PRICES, model) ? MODEL_PRICES[model] : undefined;
const nanoToMicro = (nano: number) => Math.ceil(nano / 1000);

/** The most a prompt of this many characters can be, in tokens: never fewer than one per character. */
const promptCeiling = (chars: number) => chars;

/** The most a call can cost, reserved before it is made; null for a model without a known price. */
export function maxCallCost(
  model: string,
  call: { promptChars: number; maxOutputTokens: number },
): number | null {
  const p = pricesOf(model);
  if (!p) return null;
  return nanoToMicro(
    promptCeiling(call.promptChars) * p.cacheWrite + call.maxOutputTokens * p.output,
  );
}

/** What the call cost, all attempts together; null when a model's price is unknown. */
export function callCost(attempts: readonly AttemptUsage[]): number | null {
  if (attempts.length === 0) return null;
  let nano = 0;
  for (const a of attempts) {
    const p = pricesOf(a.model);
    if (!p) return null;
    nano +=
      a.input * p.input +
      a.cacheWrite * p.cacheWrite +
      a.cacheRead * p.cacheRead +
      a.output * p.output;
  }
  return nanoToMicro(nano);
}

/** One web search of the provider: $10 per 1,000; the pages it returns are paid as input. */
export const WEB_SEARCH_COST = 10_000;

export const centsToMicro = (cents: number) => cents * 10_000;

/** Speech to text: $0.20 per hour of audio. Whole micro-dollars, rounded up. */
export const hearingCost = (seconds: number) => Math.ceil((Math.ceil(seconds) * 200_000) / 3600);
/** A call with the voice secretary: $0.08 a minute, billed by the second (ADR-123). */
export const callingCost = (seconds: number) => Math.ceil((Math.ceil(seconds) * 80_000) / 60);
/** Text to speech: $0.04 per 1,000 characters. */
export const speakingCost = (characters: number) => characters * 40;
