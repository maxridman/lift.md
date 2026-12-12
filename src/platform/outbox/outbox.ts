import type { ActorContext } from "../actor/actor";
import { outbox, processedEvent } from "../db/schema";
import type { DbExecutor } from "../db/transaction";
import { newId } from "../ids/ids";
import type { JsonObject } from "../json";

/**
 * Transactional outbox (docs/ARCHITECTURE.md section 3.6). A service emits
 * in the same transaction as its change, so the event exists exactly when the
 * change does. The worker relays unpublished rows (phase 4); subscribers call
 * markProcessed to skip duplicates. Payloads carry ids and minimal facts,
 * never personal data snapshots or secrets.
 */
export interface DomainEvent {
  /** `<module>.<entity>.<verb>.v<N>`, for example `register.client.created.v1`. */
  type: `${string}.${string}.v${number}`;
  aggregateType: string;
  aggregateId: string;
  payload: JsonObject;
}

const EVENT_TYPE = /^[a-z_]+(\.[a-z_]+)+\.v[0-9]+$/;

/** Inserts the event and returns its id. Call it with the transaction of the change. */
export async function emit(
  tx: DbExecutor,
  actor: ActorContext | null,
  event: DomainEvent,
): Promise<string> {
  if (!EVENT_TYPE.test(event.type)) throw new Error(`invalid event type: ${event.type}`);
  if (!/^[a-z_]{1,64}$/.test(event.aggregateType)) throw new Error("invalid aggregate type");
  if (event.aggregateId.length < 1 || event.aggregateId.length > 200) {
    throw new Error("invalid aggregate id");
  }
  const eventId = newId();
  await tx.insert(outbox).values({
    eventId,
    eventType: event.type,
    aggregateType: event.aggregateType,
    aggregateId: event.aggregateId,
    payload: event.payload,
    actorId: actor?.kind === "user" ? actor.userId : (actor?.onBehalfOf ?? null),
  });
  return eventId;
}

/**
 * Records that `subscriber` handled `eventId`. Returns false when it already
 * had, so the caller skips the work. Call it in the handler's transaction.
 */
export async function markProcessed(
  tx: DbExecutor,
  subscriber: string,
  eventId: string,
): Promise<boolean> {
  const inserted = await tx
    .insert(processedEvent)
    .values({ subscriber, eventId })
    .onConflictDoNothing()
    .returning({ eventId: processedEvent.eventId });
  return inserted.length === 1;
}
