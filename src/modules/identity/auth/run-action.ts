import type { ActionRunner } from "@/platform/action";
import { getDb } from "@/platform/db";
import { actionLimiter } from "@/platform/http/rate-limit";
import { newId } from "@/platform/ids";
import { logger } from "@/platform/logger";

import { currentActor } from "./server";

/**
 * The app's server action runner (docs/API.md section 1): the actor of the
 * request from its session, then Zod, then the service. Every module's
 * actions.ts uses it through `@/modules/identity`. Next's request APIs (and
 * the runner, which uses next/navigation) load on first use, so the CLI and the worker can import the module index.
 */
let runner: ActionRunner | undefined;

export const runAction: ActionRunner = async (raw, schema, run, options) => {
  if (!runner) {
    const [{ headers }, { revalidatePath }, { createActionRunner }] = await Promise.all([
      import("next/headers"),
      import("next/cache"),
      import("@/platform/action"),
    ]);
    runner = createActionRunner({
      getActor: async ({ requestId }) => currentActor(await headers(), requestId),
      logger: logger(),
      newRequestId: newId,
      revalidate: (path) => revalidatePath(path, "layout"),
      db: getDb,
      limiter: actionLimiter,
    });
  }
  return runner(raw, schema, run, options);
};
