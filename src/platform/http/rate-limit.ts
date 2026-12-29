import type { ActorContext } from "@/platform/actor";

/**
 * In-memory token bucket per key (docs/SECURITY.md section 7, "Rate
 * limiting": acceptable while there is one app instance). `take` spends one
 * token and answers 0, or the whole seconds until the next token. The oldest
 * key is dropped when `maxKeys` is reached, so memory stays bounded.
 */
export interface RateLimiter {
  take(key: string): number;
  size(): number;
}

export function createRateLimiter(options: {
  perMinute: number;
  now?: () => number;
  maxKeys?: number;
}): RateLimiter {
  const capacity = options.perMinute;
  const msPerToken = 60_000 / capacity;
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 10_000;
  const buckets = new Map<string, { tokens: number; at: number }>();
  return {
    take(key) {
      const t = now();
      const bucket = buckets.get(key) ?? { tokens: capacity, at: t };
      buckets.delete(key);
      const tokens = Math.min(capacity, bucket.tokens + (t - bucket.at) / msPerToken);
      if (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value!);
      if (tokens >= 1) {
        buckets.set(key, { tokens: tokens - 1, at: t });
        return 0;
      }
      buckets.set(key, { tokens, at: t });
      return Math.ceil(((1 - tokens) * msPerToken) / 1000);
    },
    size: () => buckets.size,
  };
}

/** The `session` class: 120 requests a minute per signed-in user (API routes). */
export const sessionLimiter = createRateLimiter({ perMinute: 120 });
/** Server actions (every mutation from a page): 120 a minute per signed-in user. */
export const actionLimiter = createRateLimiter({ perMinute: 120 });
/**
 * The `tiles` class: 1,200 byte-range reads a minute per user for the
 * self-hosted map (ADR-071); panning and zooming fetch many small ranges.
 */
export const tilesLimiter = createRateLimiter({ perMinute: 1200 });
/**
 * The `assistant` class (ADR-105): 240 looks a minute per user at a question
 * being answered, apart from `session` so the waiting never blocks the pages.
 */
export const assistantLimiter = createRateLimiter({ perMinute: 240 });
/** The global search box: 30 searches a minute per user (it runs two ILIKE scans). */
export const searchLimiter = createRateLimiter({ perMinute: 30 });
/**
 * Spends one of the actor's searches (searchLimiter, keyed by user, or by
 * name for a system actor). Answers 0, or the seconds to wait. Shared by
 * every company-register search: the Company Search page, the New Client
 * form's search and the global search.
 */
export function takeSearch(ctx: ActorContext): number {
  return searchLimiter.take(ctx.kind === "user" ? ctx.userId : ctx.name);
}
/** Import uploads: 10 files a minute per user (each is parsed in memory by the worker). */
export const uploadLimiter = createRateLimiter({ perMinute: 10 });
/** The `qr` class: 30 sticker scans a minute per client IP (`/e/*`, before any session check). */
export const qrLimiter = createRateLimiter({ perMinute: 30 });

/** The `anonymous` class: 20 requests a minute per client address (Telegram sign-in, ADR-066). */
export const anonymousLimiter = createRateLimiter({ perMinute: 20 });

/** The `link` class: 60 requests a minute per client address to external links (ADR-111). */
export const linkLimiter = createRateLimiter({ perMinute: 60 });
/**
 * The `calendar-feed` class: 30 reads a minute per client address of the
 * private calendar link (ADR-099); calendar apps poll it every few hours.
 */
export const feedLimiter = createRateLimiter({ perMinute: 30 });
