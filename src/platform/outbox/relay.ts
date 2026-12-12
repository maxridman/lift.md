import { and, asc, isNull, lt, sql } from "drizzle-orm";
import { fromDrizzle, type SendOptions } from "pg-boss";

import { outbox } from "../db/schema";
import type { Db, Tx } from "../db/transaction";
import { jobId } from "../jobs/jobs";
import type { Logger } from "../logger/logger";

/**
 * Outbox relay (docs/ARCHITECTURE.md section 3.6). One call publishes up to
 * `limit` unpublished events: it locks them with SKIP LOCKED, so concurrent
 * relays never take the same row, sends one pg-boss job per subscriber in the
 * same transaction (a deterministic job id makes a re-send a no-op), and sets
 * `published_at`. An event whose send fails stays unpublished with
 * `attempts` and `last_error` recorded and is retried on the next pass,
 * up to MAX_RELAY_ATTEMPTS.
 */
export interface JobMessage {
  eventId: string;
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload: unknown;
  occurredAt: string;
}

/** The part of pg-boss the relay uses; a test can pass a fake. */
export interface JobSender {
  send(queue: string, data: object, options: SendOptions): Promise<string | null>;
}

export type SubscribersOf = (eventType: string) => readonly string[];

export const MAX_RELAY_ATTEMPTS = 20;

export interface RelayResult {
  published: number;
  failed: number;
}

export async function relayOutbox(
  db: Db,
  sender: JobSender,
  subscribersOf: SubscribersOf,
  options: {
    limit?: number;
    logger?: Logger;
    /**
     * Called in the relay's transaction when an event reaches the last
     * attempt, so the worker can alert administrators (M2 phase 9). A
     * failure here is logged and doesn't stop the relay.
     */
    onGiveUp?: (tx: Tx, event: { eventId: string; eventType: string }) => Promise<void>;
  } = {},
): Promise<RelayResult> {
  const limit = options.limit ?? 100;
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(outbox)
      .where(and(isNull(outbox.publishedAt), lt(outbox.attempts, MAX_RELAY_ATTEMPTS)))
      .orderBy(asc(outbox.id))
      .limit(limit)
      .for("update", { skipLocked: true });

    const result: RelayResult = { published: 0, failed: 0 };
    for (const row of rows) {
      const message: JobMessage = {
        eventId: row.eventId,
        type: row.eventType,
        aggregateType: row.aggregateType,
        aggregateId: row.aggregateId,
        payload: row.payload,
        occurredAt: row.occurredAt.toISOString(),
      };
      try {
        // A savepoint per event: one failing send doesn't undo the others.
        await tx.transaction(async (sp) => {
          for (const subscriber of subscribersOf(row.eventType)) {
            await sender.send(subscriber, message, {
              id: jobId(subscriber, row.eventId),
              singletonKey: `${subscriber}:${row.eventId}`,
              db: fromDrizzle(sp, sql),
            });
          }
          await sp
            .update(outbox)
            .set({
              publishedAt: sql`now()`,
              attempts: sql`${outbox.attempts} + 1`,
              lastError: null,
            })
            .where(sql`${outbox.id} = ${row.id}`);
        });
        result.published += 1;
      } catch (error) {
        result.failed += 1;
        const attempts = row.attempts + 1;
        await tx
          .update(outbox)
          .set({ attempts, lastError: describe(error) })
          .where(sql`${outbox.id} = ${row.id}`);
        const gaveUp = attempts >= MAX_RELAY_ATTEMPTS;
        options.logger?.[gaveUp ? "error" : "warn"](
          { eventId: row.eventId, eventType: row.eventType, attempts, error: describe(error) },
          gaveUp ? "outbox event gave up" : "outbox send failed",
        );
        if (gaveUp && options.onGiveUp) {
          try {
            await tx.transaction((sp) =>
              options.onGiveUp!(sp, { eventId: row.eventId, eventType: row.eventType }),
            );
          } catch (hookError) {
            options.logger?.error(
              { eventId: row.eventId, error: describe(hookError) },
              "outbox give-up alert failed",
            );
          }
        }
      }
    }
    return result;
  });
}

/** Error text for `last_error`: the message only, bounded, without bound SQL parameters. */
function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\nparams:")[0]!.slice(0, 500);
}
