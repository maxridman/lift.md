import type { Job } from "pg-boss";
import { z } from "zod";

import {
  answerQuestion,
  type AssistantModel,
  speakAnswer,
  type Speaker,
  type Transcriber,
} from "@/modules/assistant";
import { type SystemActor, systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

const messageSchema = z.object({ eventId: z.uuid(), payload: z.unknown() });
type JobLike = Pick<Job<unknown>, "data">;

/** The worker's own rights: the queue, and the budget bell. Help is read with the asker's rights. */
export const assistantWorker = (requestId: string): SystemActor =>
  systemActor("worker:assistant.answer", ["assistant.use", "assistant.manage"], { requestId });

/** `assistant.answer` (ADR-105): one question, transcribed if spoken, two model calls, one answer. */
export function answerQuestionHandler(
  db: Db,
  deps: { model?: AssistantModel; transcriber?: Transcriber },
) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return answerQuestion(db, assistantWorker(eventId), { payload }, deps);
  };
}

/** `assistant.speak` (ADR-105 step 4): one answer read aloud. */
export function speakAnswerHandler(
  db: Db,
  deps: { speaker?: Speaker; onError?: (error: unknown) => void },
) {
  return async (job: JobLike) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return speakAnswer(db, assistantWorker(eventId), { payload }, deps);
  };
}
