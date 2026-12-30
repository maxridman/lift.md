import type { Job } from "pg-boss";
import { z } from "zod";

import { checkLine, connectCall, secretaryWorker, type VoiceProvider } from "@/modules/secretary";
import type { Db } from "@/platform/db/transaction";

const messageSchema = z.object({ eventId: z.uuid(), payload: z.unknown() });

/** `secretary.connect` (ADR-123): gets the line for one call. */
export function connectCallHandler(
  db: Db,
  deps: { provider?: VoiceProvider; voiceUrl?: string; onError?: (error: unknown) => void },
) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return connectCall(db, secretaryWorker(eventId), { payload }, deps);
  };
}

/** `secretary.check-line` (ADR-123): why a call never reached the voice service, for the log. */
export function checkLineHandler(db: Db, deps: { provider?: VoiceProvider }) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return checkLine(db, secretaryWorker(eventId), { payload }, deps);
  };
}
