import { createApiRoute } from "@/platform/http/api";
import { assistantLimiter, sessionLimiter, tilesLimiter } from "@/platform/http/rate-limit";
import { newId } from "@/platform/ids";
import { logger } from "@/platform/logger";

import { currentActor } from "./server";

/**
 * The app's /api/v1 route runner (docs/API.md section 2): every module's
 * route handlers use it through `@/modules/identity`.
 */
let route: ReturnType<typeof createApiRoute> | undefined;

export const apiRoute: ReturnType<typeof createApiRoute> = (request, handler, name) => {
  route ??= createApiRoute({
    getActor: (req, requestId) => currentActor(req.headers, requestId),
    logger: logger(),
    newRequestId: newId,
    limiter: sessionLimiter,
  });
  return route(request, handler, name);
};

let tiles: ReturnType<typeof createApiRoute> | undefined;

/** The same runner with the `tiles` rate-limit class, for the map tiles route only. */
export const tilesApiRoute: ReturnType<typeof createApiRoute> = (request, handler, name) => {
  tiles ??= createApiRoute({
    getActor: (req, requestId) => currentActor(req.headers, requestId),
    logger: logger(),
    newRequestId: newId,
    limiter: tilesLimiter,
  });
  return tiles(request, handler, name);
};

let assistant: ReturnType<typeof createApiRoute> | undefined;

/** The same runner with the `assistant` rate-limit class, for the panel waiting for its answer. */
export const assistantApiRoute: ReturnType<typeof createApiRoute> = (request, handler, name) => {
  assistant ??= createApiRoute({
    getActor: (req, requestId) => currentActor(req.headers, requestId),
    logger: logger(),
    newRequestId: newId,
    limiter: assistantLimiter,
  });
  return assistant(request, handler, name);
};
