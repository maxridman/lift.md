import { z } from "zod";

import { actorOnBehalfOf } from "@/modules/identity";
import { type ActorContext, authorize, can } from "@/platform/actor";
import { type Db, inTransaction } from "@/platform/db/transaction";

import { countReadings, insertAudio, moveSpeech, type QuestionRow } from "../db/assistant";
import { speakingCost } from "../engine/cost";
import { MAX_AUDIO_BYTES, MAX_SPOKEN, READINGS_PER_ANSWER } from "../engine/limits";
import { type Speaker, wasRefusedByProvider } from "../ports";
import { cancelPaidCall, reservePaidCall, settleCall } from "./budget";
import { clock, type ClockDeps } from "./clock";

/*
 * Reading an answer aloud (ADR-105 step 4). One try per request: the text is
 * already on the screen and the person can press again.
 */
const USE = "assistant.use" as const;
const jobSchema = z.object({ questionId: z.uuid() });

export type SpeakOutcome = "ready" | "failed" | "skipped";

/** Whole sentences up to the limit, so a long answer doesn't stop in the middle of a word. */
export function spokenPart(answer: string): string {
  if (answer.length <= MAX_SPOKEN) return answer;
  const cut = answer.slice(0, MAX_SPOKEN);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return end > 0 ? cut.slice(0, end + 1).trim() : cut;
}

async function makeSpeech(
  db: Db,
  ctx: ActorContext,
  row: QuestionRow,
  speaker: Speaker,
  deps: ClockDeps,
): Promise<boolean> {
  const text = spokenPart(row.answer ?? "");
  if (!text) return false;
  // The person's rights as they are now, as for the answer itself.
  const person = await actorOnBehalfOf(db, {
    userId: row.authorId,
    job: "assistant.speak",
    requestId: row.id,
    now: clock(deps),
  });
  if (!person || !can(person, USE)) return false;
  if ((await countReadings(db, row.id)) >= READINGS_PER_ANSWER) return false;
  const cost = speakingCost(text.length);
  const id = await reservePaidCall(
    db,
    ctx,
    {
      questionId: row.id,
      userId: row.authorId,
      provider: "elevenlabs",
      purpose: "speak",
      model: speaker.model,
      maxCostMicroUsd: cost,
    },
    clock(deps),
  );
  if (!id) return false;
  let speech;
  try {
    speech = await speaker.speak({ text, language: row.locale });
  } catch (error) {
    if (wasRefusedByProvider(error)) await cancelPaidCall(db, id, clock(deps));
    throw error;
  }
  await settleCall(db, id, cost, clock(deps));
  const { bytes, mimeType } = speech;
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_AUDIO_BYTES) return false;
  return inTransaction(db, async (tx) => {
    if (!(await moveSpeech(tx, row.id, ["working"], "ready"))) return false;
    await insertAudio(tx, {
      questionId: row.id,
      kind: "answer",
      mimeType,
      bytes,
      createdAt: clock(deps),
    });
    return true;
  });
}

/** Makes the spoken answer. `onError` gets a provider's error for the log: it holds no text. */
export async function speakAnswer(
  db: Db,
  ctx: ActorContext,
  job: { payload: unknown },
  deps: ClockDeps & { speaker?: Speaker; onError?: (error: unknown) => void } = {},
): Promise<SpeakOutcome> {
  authorize(ctx, USE);
  const { questionId } = jobSchema.parse(job.payload);
  const row = await moveSpeech(db, questionId, ["waiting"], "working");
  if (!row) return "skipped";
  let made = false;
  try {
    made = deps.speaker ? await makeSpeech(db, ctx, row, deps.speaker, deps) : false;
  } catch (error) {
    deps.onError?.(error);
  }
  if (made) return "ready";
  await moveSpeech(db, questionId, ["working"], "failed");
  return "failed";
}
