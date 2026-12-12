import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";

import type { ActorContext } from "../actor/actor";
import type { RateLimiter } from "../http/rate-limit";
import type { Db } from "../db/transaction";
import { idempotent } from "../idempotency/idempotency";
import type { JsonValue } from "../json";
import type { Logger } from "../logger/logger";
import {
  DomainError,
  Forbidden,
  type Problem,
  problemFromError,
  RateLimited,
  Unauthenticated,
} from "../problem/problem";

/**
 * The server action runner (docs/API.md section 1). In order: a request id,
 * the actor (401 before anything is parsed), the per-user action budget
 * (429), Zod parsing (422), the service
 * call, then revalidation on success only. Every failure becomes a problem;
 * nothing thrown escapes to the client, and 5xx details stay in the logs.
 */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; problem: Problem };

export interface ActionRunnerDeps {
  getActor(context: { requestId: string }): Promise<ActorContext | null>;
  logger: Logger;
  newRequestId(): string;
  revalidate(path: string): void;
  /** The database for idempotent actions (options.idempotency). */
  db?(): Db;
  /** Spends one token per call and user before parsing (429 when empty). */
  limiter?: RateLimiter;
}

export interface ActionOptions {
  /** Routes to refresh after a successful mutation. */
  revalidate?: readonly string[];
  /** For logs: the action's name. */
  name?: string;
  /**
   * Makes the action idempotent (docs/API.md section 2): the form sends an
   * `idempotencyKey` (useIdempotencyKey in @/ui) next to its fields; the
   * runner strips it before parsing, runs the service inside the key's
   * transaction (passed as the third argument) and replays the first result
   * for a repeated submit. A missing key is refused (422). Results must be
   * JSON values.
   */
  idempotency?: { scope: string };
}

export type ActionRunner = <Schema extends z.ZodType, T>(
  raw: unknown,
  schema: Schema,
  run: (ctx: ActorContext, input: z.output<Schema>, tx?: Db) => Promise<T>,
  options?: ActionOptions,
) => Promise<ActionResult<T>>;

export function createActionRunner(deps: ActionRunnerDeps): ActionRunner {
  return async (raw, schema, run, options = {}) => {
    const requestId = deps.newRequestId();
    const log = deps.logger.child({ requestId, action: options.name });
    try {
      const ctx = await deps.getActor({ requestId });
      if (!ctx) throw new Unauthenticated();
      const wait = deps.limiter?.take(ctx.kind === "user" ? ctx.userId : ctx.name) ?? 0;
      if (wait > 0) throw new RateLimited(wait);
      let data: Awaited<ReturnType<typeof run>>;
      if (options.idempotency) {
        const { idempotencyKey, fields } = splitKey(raw);
        const input = schema.parse(fields);
        if (!deps.db) throw new Error("idempotent actions need deps.db");
        if (ctx.kind !== "user") throw new Unauthenticated();
        const { response } = await idempotent(
          deps.db(),
          {
            actorId: ctx.userId,
            key: idempotencyKey,
            scope: `action ${options.idempotency.scope}`,
            body: input,
          },
          // A transaction handle works where services expect Db: their own
          // transactions become savepoints, so the work commits with the key.
          async (tx) => ((await run(ctx, input, tx as unknown as Db)) ?? null) as JsonValue,
        );
        data = response as typeof data;
      } else {
        data = await run(ctx, schema.parse(raw));
      }
      // The change is committed: a failed revalidation is logged, not reported as a failure.
      for (const path of options.revalidate ?? []) {
        try {
          deps.revalidate(path);
        } catch (error) {
          log.error({ err: error, path }, "revalidation failed");
        }
      }
      return { ok: true, data };
    } catch (error) {
      // redirect() and notFound() are Next control flow, not failures.
      unstable_rethrow(error);
      const problem = problemFromError(error, { requestId });
      if (problem.status >= 500) {
        log.error({ err: error }, "action failed");
      } else if (error instanceof DomainError) {
        const permission = error instanceof Forbidden ? error.permission : undefined;
        log.warn({ code: problem.code, permission }, "action refused");
      }
      return { ok: false, problem };
    }
  };
}

class IdempotencyKeyMissing extends DomainError {
  constructor() {
    super({
      code: "idempotency_key_invalid",
      status: 422,
      errors: [{ path: "idempotencyKey", code: "required" }],
    });
  }
}

/** Takes the idempotency key off a form's values; the schema sees only the fields. */
function splitKey(raw: unknown): { idempotencyKey: string; fields: unknown } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new IdempotencyKeyMissing();
  const { idempotencyKey, ...fields } = raw as Record<string, unknown>;
  if (typeof idempotencyKey !== "string") throw new IdempotencyKeyMissing();
  return { idempotencyKey, fields };
}
