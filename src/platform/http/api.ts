import type { ActorContext } from "@/platform/actor";
import type { Logger } from "@/platform/logger";
import {
  DomainError,
  Forbidden,
  problemFromError,
  RateLimited,
  Unauthenticated,
} from "@/platform/problem";

import type { RateLimiter } from "./rate-limit";

/**
 * JSON route handlers under /api/v1 (docs/API.md section 2): the actor from
 * the session, then the handler; errors become RFC 9457 problem+json with a
 * stable code and the request id, never a stack or SQL. bigint values (money
 * in bani) are sent as digit strings. Responses are never cached.
 */
export interface ApiDeps {
  getActor(request: Request, requestId: string): Promise<ActorContext | null>;
  logger: Logger;
  newRequestId(): string;
  /** The `session` rate-limit class, one bucket per actor (docs/SECURITY.md section 7). */
  limiter?: RateLimiter;
}

/** Returns JSON-serializable data, or a Response for a file download. */
export type ApiHandler = (request: Request, ctx: ActorContext) => Promise<unknown>;

const json = (value: unknown) =>
  JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? v.toString() : v));

export function createApiRoute(deps: ApiDeps) {
  return async (request: Request, handler: ApiHandler, name?: string): Promise<Response> => {
    const requestId = deps.newRequestId();
    const log = deps.logger.child({ requestId, route: name });
    try {
      const ctx = await deps.getActor(request, requestId);
      if (!ctx) throw new Unauthenticated();
      const wait = deps.limiter?.take(ctx.kind === "user" ? ctx.userId : `system:${ctx.name}`) ?? 0;
      if (wait > 0) throw new RateLimited(wait);
      const data = await handler(request, ctx);
      // A file download: the handler built the response; it is never cached
      // either, unless the handler marked it for this user's browser only
      // ("private", e.g. map tiles).
      if (data instanceof Response) {
        if (!/^private\b/.test(data.headers.get("Cache-Control") ?? "")) {
          data.headers.set("Cache-Control", "no-store");
        }
        return data;
      }
      return new Response(json(data), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    } catch (error) {
      const problem = problemFromError(error, {
        requestId,
        instance: new URL(request.url).pathname,
      });
      if (problem.status >= 500) log.error({ err: error }, "api request failed");
      else if (error instanceof DomainError) {
        const permission = error instanceof Forbidden ? error.permission : undefined;
        log.warn({ code: problem.code, permission }, "api request refused");
      }
      const headers: Record<string, string> = {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
      };
      if (error instanceof RateLimited) headers["Retry-After"] = String(error.retryAfterSeconds);
      return new Response(JSON.stringify(problem), { status: problem.status, headers });
    }
  };
}

/** Query parameters as an object of strings (repeated keys keep the last value). */
export function searchParamsObject(request: Request): Record<string, string> {
  return Object.fromEntries(new URL(request.url).searchParams);
}
