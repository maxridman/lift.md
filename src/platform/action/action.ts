import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";

import type { ActorContext } from "../actor/actor";
import type { Logger } from "../logger/logger";
import {
  DomainError,
  Forbidden,
  type Problem,
  problemFromError,
  Unauthenticated,
} from "../problem/problem";

/**
 * The server action runner (docs/API.md section 1). In order: a request id,
 * the actor (401 before anything is parsed), Zod parsing (422), the service
 * call, then revalidation on success only. Every failure becomes a problem;
 * nothing thrown escapes to the client, and 5xx details stay in the logs.
 */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; problem: Problem };

export interface ActionRunnerDeps {
  getActor(context: { requestId: string }): Promise<ActorContext | null>;
  logger: Logger;
  newRequestId(): string;
  revalidate(path: string): void;
}

export interface ActionOptions {
  /** Routes to refresh after a successful mutation. */
  revalidate?: readonly string[];
  /** For logs: the action's name. */
  name?: string;
}

export type ActionRunner = <Schema extends z.ZodType, T>(
  raw: unknown,
  schema: Schema,
  run: (ctx: ActorContext, input: z.output<Schema>) => Promise<T>,
  options?: ActionOptions,
) => Promise<ActionResult<T>>;

export function createActionRunner(deps: ActionRunnerDeps): ActionRunner {
  return async (raw, schema, run, options = {}) => {
    const requestId = deps.newRequestId();
    const log = deps.logger.child({ requestId, action: options.name });
    try {
      const ctx = await deps.getActor({ requestId });
      if (!ctx) throw new Unauthenticated();
      const input = schema.parse(raw);
      const data = await run(ctx, input);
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
