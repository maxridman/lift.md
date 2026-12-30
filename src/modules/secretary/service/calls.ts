import { randomUUID } from "node:crypto";
import type { z } from "zod";

import { settleVoice } from "@/modules/assistant";
import { recordAudit } from "@/modules/audit";
import { actingUser, type ActorContext, authorize, systemActor, can } from "@/platform/actor";
import { type Db, inTransaction, postgresError, type DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  type CallRow,
  closeCall,
  countCalls,
  insertCall,
  type LinkRow,
  selectCall,
  selectLinks,
  selectOpenCallIds,
  selectPerson,
  selectSettings,
  takeToken,
} from "../db/secretary";
import {
  type CallFailure,
  type CallLocale,
  CALLS_PER_DAY,
  type CallStatus,
} from "../engine/limits";
import type { callIdSchema } from "../schemas";
import { clock, type ClockDeps, dayStart } from "./clock";
import { languageOf } from "./format";

/*
 * Calling the secretary (ADR-123). A call is a row and an event in one
 * transaction; the worker gets the line from the provider (service/connect.ts)
 * and the voice service answers (service/turn.ts). Only the caller reads their
 * call. Nothing said in it is kept, here or in the audit log.
 */
const CALL = "secretary.call" as const;

export const CALL_REQUESTED = "secretary.call.requested.v1";
export const CONNECT_SUBSCRIBER = "secretary.connect";
/** The caller had the line, but the provider never came to us for her words. */
export const CALL_UNANSWERED = "secretary.call.unanswered.v1";
export const CHECK_LINE_SUBSCRIBER = "secretary.check-line";

export interface CallView {
  id: string;
  status: CallStatus;
  failure: CallFailure | null;
  locale: CallLocale;
  /** What she is called in the call's language. */
  secretary: string;
  /** Records opened so far, latest first. */
  links: LinkRow[];
}

/** The rights the module itself needs: the budget, and the bell about it. */
export const secretaryWorker = (requestId: string = randomUUID()) =>
  systemActor("worker:secretary", [CALL, "secretary.manage"], { requestId });

const nameIn = async (db: DbExecutor, locale: CallLocale): Promise<string> => {
  const s = await selectSettings(db);
  return { ro: s.nameRo, ru: s.nameRu, en: s.nameEn }[locale];
};

/** Ends an open call, settles what its voice cost, and writes the audit row. */
export async function finish(
  tx: DbExecutor,
  ctx: ActorContext,
  id: string,
  end: { failure: CallFailure | null; now: Date },
): Promise<CallRow | null> {
  const row = await closeCall(tx, id, end);
  if (!row) return null;
  if (row.paidCallId) {
    await settleVoice(
      tx,
      secretaryWorker(ctx.requestId),
      row.paidCallId,
      row.seconds ?? 0,
      end.now,
    );
  }
  await recordAudit(tx, ctx, {
    action: "secretary.call.end",
    entityType: "secretary_call",
    entityId: id,
    before: null,
    after: { failure: row.failure, seconds: row.seconds, questions: row.questions },
  });
  // `seconds` counts from the moment the browser took its pass (closeCall).
  if (row.conversationId && !row.startedAt && (row.seconds ?? 0) > 0) {
    await emit(tx, ctx, {
      type: CALL_UNANSWERED,
      aggregateType: "secretary_call",
      aggregateId: id,
      payload: { callId: id },
    });
  }
  return row;
}

/** Asks for a line. A call the person left open, in a closed tab say, ends here. */
export async function requestCall(
  db: Db,
  ctx: ActorContext,
  input: { locale: CallLocale },
  deps: ClockDeps = {},
): Promise<CallView> {
  authorize(ctx, CALL);
  const by = actingUser(ctx, CALL);
  const sessionId = ctx.kind === "user" ? ctx.sessionId : undefined;
  if (!sessionId) throw new Forbidden(CALL);
  const now = clock(deps);
  const id = newId(now);
  return inTransaction(db, async (tx) => {
    for (const old of await selectOpenCallIds(tx, by)) {
      await finish(tx, ctx, old, { failure: null, now });
    }
    if ((await countCalls(tx, by, dayStart(now))) >= CALLS_PER_DAY) {
      throw new Conflict("secretary_daily_limit");
    }
    const locale = languageOf(await selectPerson(tx, by), input.locale);
    await insertCall(tx, { id, userId: by, sessionId, locale, createdAt: now }).catch(
      (error: unknown) => {
        // Two presses at the same moment.
        if (postgresError(error)?.constraint === "call_open_uq") {
          throw new Conflict("secretary_busy");
        }
        throw error;
      },
    );
    await recordAudit(tx, ctx, {
      action: "secretary.call.start",
      entityType: "secretary_call",
      entityId: id,
      before: null,
      after: { locale },
    });
    await emit(tx, ctx, {
      type: CALL_REQUESTED,
      aggregateType: "secretary_call",
      aggregateId: id,
      payload: { callId: id },
    });
    return {
      id,
      status: "requested" as const,
      failure: null,
      locale,
      secretary: await nameIn(tx, locale),
      links: [],
    };
  });
}

async function ownCall(db: DbExecutor, ctx: ActorContext, id: string): Promise<CallRow> {
  authorize(ctx, CALL);
  const by = actingUser(ctx, CALL);
  const row = await selectCall(db, id);
  if (!row || row.userId !== by) throw new NotFound();
  return row;
}

/** The caller's own call, for the panel that waits for the line and shows the records. */
export async function getMyCall(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.output<typeof callIdSchema>,
): Promise<CallView> {
  const row = await ownCall(db, ctx, input.callId);
  const links = await selectLinks(db, row.id);
  return {
    id: row.id,
    status: row.status,
    failure: row.failure,
    locale: row.locale,
    secretary: await nameIn(db, row.locale),
    // By today's rights: an old call may name a client the person can no longer open.
    links: links.filter((l) => can(ctx, l.kind === "project" ? "projects.read" : "register.read")),
  };
}

/** The one-time pass to the line and her first words. A second ask finds nothing. */
export async function joinCall(
  db: Db,
  ctx: ActorContext,
  input: z.output<typeof callIdSchema>,
): Promise<{ token: string; greeting: string }> {
  const row = await ownCall(db, ctx, input.callId);
  // Only the sign-in that asked for the call gets its pass.
  if (ctx.kind !== "user" || ctx.sessionId !== row.sessionId) throw new NotFound();
  const token = await inTransaction(db, (tx) => takeToken(tx, row.id, row.userId));
  if (!token) throw new Conflict("secretary_line_taken");
  return { token, greeting: row.greeting ?? "" };
}

/** The caller hung up. Ending a call that has ended does nothing. */
export async function hangUp(
  db: Db,
  ctx: ActorContext,
  input: z.output<typeof callIdSchema>,
  deps: ClockDeps = {},
): Promise<void> {
  const row = await ownCall(db, ctx, input.callId);
  await inTransaction(db, (tx) => finish(tx, ctx, row.id, { failure: null, now: clock(deps) }));
}
