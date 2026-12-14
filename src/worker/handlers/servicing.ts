import type { Job } from "pg-boss";
import { z } from "zod";

import type { ObjectStorage } from "@/modules/documents";
import { type ServicingTranscriber, transcribeVisitVoice } from "@/modules/servicing";
import type { Db } from "@/platform/db/transaction";

const transcribeMessage = z.object({
  eventId: z.uuid(),
  payload: z.union([
    z.object({ fileId: z.uuid(), ownerModule: z.string().min(1).max(40) }),
    z.object({ entryId: z.uuid(), fileIds: z.array(z.uuid()).max(50) }),
  ]),
});

/**
 * `servicing.transcribe`: a servable file (`documents.file.scanned.v1`) or a
 * saved visit's uploads (`servicing.log_files.attached.v1`) to speech-to-text.
 */
export function transcribeVisitHandler(
  db: Db,
  deps: { storage: ObjectStorage; transcriber?: ServicingTranscriber },
) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = transcribeMessage.parse(job.data);
    return transcribeVisitVoice(db, deps, { ...payload, eventId });
  };
}
