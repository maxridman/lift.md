import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

import { selectCall } from "../db/secretary";
import type { LineReport, VoiceProvider } from "../ports";

/** The provider needs a moment to close a conversation. */
const LOOKS = 3;
const BETWEEN_LOOKS_MS = 8_000;

const jobSchema = z.object({ callId: z.uuid() });

export type LineCheck = { callId: string; test: string } & LineReport;

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : "unknown error");
const unread = (error: unknown): LineReport => ({
  over: true,
  status: "unread",
  error: wordsOf(error),
  ending: null,
  plan: null,
});

/**
 * Asks the provider why a call never reached our voice service (ADR-123): the
 * browser and we only see that the line closed. As nothing is kept at the
 * provider, a short test line of our own asks once more. Null when there is
 * nothing to ask.
 */
export async function checkLine(
  db: Db,
  ctx: ActorContext,
  job: { payload: unknown },
  deps: { provider?: VoiceProvider; wait?: (ms: number) => Promise<unknown> },
): Promise<LineCheck | null> {
  authorize(ctx, "secretary.call");
  const { callId } = jobSchema.parse(job.payload);
  const { provider, wait = sleep } = deps;
  const call = await selectCall(db, callId);
  if (!provider || !call?.conversationId || !call.engineId) return null;
  const { conversationId, engineId } = call;
  // Each half is worth having without the other, so neither may lose the other.
  const read = () => provider.readLine(conversationId).catch(unread);
  let report = await read();
  for (let look = 1; look < LOOKS && !report.over; look++) {
    await wait(BETWEEN_LOOKS_MS);
    report = await read();
  }
  return { callId, ...report, test: await provider.tryLine(engineId).catch(wordsOf) };
}
