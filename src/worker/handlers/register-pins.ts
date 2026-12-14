import type { Job } from "pg-boss";
import { z } from "zod";

import { actorOnBehalfOf } from "@/modules/identity";
import { type Geocoder, lookupMissingPins, type PinLookupResult } from "@/modules/register";
import type { Db } from "@/platform/db/transaction";

/**
 * `register.location.lookup` (ADR-071): "Find missing pins" on the requesting
 * user's behalf, with their permissions as they are now. One run at a time in
 * this process, so two requests never call the address service at once; a
 * second request while one runs is dropped (the first covers it).
 */
const schema = z.object({ eventId: z.uuid(), payload: z.object({ userId: z.uuid() }) });

/** Nominatim's usage policy: at most one request a second; a little margin. */
export const LOOKUP_PAUSE_MS = 1100;

export function pinLookupHandler(
  db: Db,
  geocoder: Geocoder,
  options: { pauseMs?: number; sleep?: (ms: number) => Promise<void> } = {},
) {
  let running = false;
  return async (
    job: Pick<Job<unknown>, "data">,
  ): Promise<PinLookupResult | "busy" | "user_inactive"> => {
    const { eventId, payload } = schema.parse(job.data);
    if (running) return "busy";
    running = true;
    try {
      const ctx = await actorOnBehalfOf(db, {
        userId: payload.userId,
        job: "register.location.lookup",
        requestId: eventId,
        now: new Date(),
      });
      if (!ctx) return "user_inactive";
      return await lookupMissingPins(db, ctx, geocoder, {
        pauseMs: options.pauseMs ?? LOOKUP_PAUSE_MS,
        ...(options.sleep ? { sleep: options.sleep } : {}),
      });
    } finally {
      running = false;
    }
  };
}
