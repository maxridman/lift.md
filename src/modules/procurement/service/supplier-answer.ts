import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { liftCodesIn, mentionsClient } from "@/modules/register";
import { actingUser, type ActorContext, authorize, systemActor } from "@/platform/actor";
import { chisinauTimeOn, todayInChisinau } from "@/platform/dates";
import { type Db, type DbExecutor, inTransaction, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, ValidationFailed } from "@/platform/problem";

import { type RequestLineRow, selectLines, selectRequest } from "../db/requests";
import {
  claimReading,
  countReadings,
  eraseOldDrafts,
  failStaleReadings,
  finishReading,
  insertReading,
  type ReadingRow,
  releaseReading,
  selectReading,
} from "../db/supplier-answer";
import { outgoingProblems, type SearchFailure } from "../engine/part-search";
import {
  ANSWER_SCHEMA,
  ANSWER_SYSTEM,
  answerPrompt,
  ANSWERS_PER_DAY,
  type AnswerDraft,
  checkAnswer,
  KEEP_DRAFT_DAYS,
  MAX_READ_ATTEMPTS,
  READ_LEASE_MS,
  READ_STALE_MS,
  withoutContacts,
} from "../engine/supplier-answer";
import type { PartSorter } from "../ports";
import { readAnswerSchema, supplierAnswerIdSchema } from "../schemas";
import { assertUsable, Unusable } from "./find-offers";
import { failureOf, GiveUp, payFor, StillHeld } from "./paid-job";

/**
 * Reading a supplier's pasted answer (ADR-109). The worker makes one paid call
 * and the answer becomes a draft for the quote form; nothing is a quote until
 * a person checks and saves it. Contacts and bank details are taken out before
 * the text is stored or sent, and the text is erased once it is read.
 */
interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();
const DAY_MS = 86_400_000;
const ago = (now: Date, ms: number) => new Date(now.getTime() - ms);
/** Thinking included. */
const READ_OUTPUT = 8192;

const USE = "procurement.sourcing.use" as const;
const NEEDS = [USE, "procurement.manage", "procurement.quote.read"] as const;

export const ANSWER_PASTED = "procurement.supplier_answer.pasted.v1";
export const READ_ANSWER_SUBSCRIBER = "procurement.read-answer";

function authorizeReading(ctx: ActorContext): string {
  for (const permission of NEEDS) authorize(ctx, permission);
  return actingUser(ctx, USE);
}

export interface SupplierAnswerView {
  id: string;
  requestId: string;
  state: "pending" | "done" | "failed";
  failure: SearchFailure | null;
  /** What was read; null after 30 days. */
  draft: AnswerDraft | null;
}

const viewOf = (row: ReadingRow): SupplierAnswerView => ({
  id: row.id,
  requestId: row.requestId,
  state: row.status === "done" || row.status === "failed" ? row.status : "pending",
  failure: row.failure,
  draft: row.draft,
});

/** Our own check, not the person's look at the clients: a buyer needn't have the register. */
const clientGuard = (requestId: string) =>
  systemActor("worker:procurement.answer-guard", ["register.read"], { requestId });

const isPrivate = async (db: DbExecutor, guard: ActorContext, text: string) =>
  liftCodesIn(text).length > 0 || (await mentionsClient(db, guard, { text }));

async function sweepStale(tx: Tx, ctx: ActorContext, now: Date, by?: string): Promise<number> {
  const failed = await failStaleReadings(tx, { before: ago(now, READ_STALE_MS), now, by });
  if (failed > 0) {
    await recordAudit(tx, ctx, {
      action: "procurement.supplier_answer.give_up",
      entityType: "supplier_answer",
      entityId: "sweep",
      before: null,
      after: { failed },
    });
  }
  return failed;
}

/** Takes a pasted answer; the worker reads it. */
export async function readSupplierAnswer(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof readAnswerSchema>,
  deps: Deps = {},
): Promise<SupplierAnswerView> {
  const by = authorizeReading(ctx);
  const { requestId, answer: pasted } = readAnswerSchema.parse(input);
  const lines = await selectLines(db, requestId);
  const answer = withoutContacts(
    pasted,
    lines.map((l) => l.code),
  );
  if (await isPrivate(db, clientGuard(ctx.requestId), answer)) {
    throw new ValidationFailed([{ path: "answer", code: "supplier_answer_private" }]);
  }
  const now = clock(deps);
  return inTransaction(db, async (tx) => {
    const request = await selectRequest(tx, requestId);
    if (!request) throw new NotFound();
    if (request.status !== "new") throw new Conflict("quotes_closed");
    await sweepStale(tx, ctx, now, by);
    const row = await insertReading(tx, {
      id: newId(now),
      requestId,
      answer,
      createdBy: by,
      createdAt: now,
    });
    if (!row) throw new Conflict("supplier_answer_running");
    // Counted with this one, which the open row keeps alone: two at once can't both pass.
    if ((await countReadings(tx, by, chisinauTimeOn(todayInChisinau(now), 0))) > ANSWERS_PER_DAY) {
      throw new Conflict("supplier_answer_daily_limit");
    }
    await recordAudit(tx, ctx, {
      action: "procurement.supplier_answer.paste",
      entityType: "supplier_answer",
      entityId: row.id,
      before: null,
      // The text itself is erased once read, so it isn't kept here either.
      after: { requestId, characters: answer.length },
    });
    await emit(tx, ctx, {
      type: ANSWER_PASTED,
      aggregateType: "supplier_answer",
      aggregateId: row.id,
      payload: { answerId: row.id },
    });
    return viewOf(row);
  });
}

/** One reading; the window asks until it is finished. Only for who pasted it. */
export async function getSupplierAnswer(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof supplierAnswerIdSchema>,
): Promise<SupplierAnswerView> {
  const by = authorizeReading(ctx);
  const { id } = supplierAnswerIdSchema.parse(input);
  const row = await selectReading(db, id);
  if (!row || row.createdBy !== by) throw new NotFound();
  return viewOf(row);
}

/* The worker */

const jobSchema = z.object({ answerId: z.uuid() });

export interface ReadDeps extends Deps {
  /** Undefined without ANTHROPIC_API_KEY. */
  reader?: PartSorter;
}

/** What the model may know of an item: a name that tells of a client or a building stays here. */
async function outgoingItems(db: Db, guard: ActorContext, lines: readonly RequestLineRow[]) {
  return Promise.all(
    lines.map(async ({ id, name, code, quantity, unit }) => {
      const problems = outgoingProblems(
        { partName: name, partNumber: code, make: null, model: null, note: unit },
        { liftCodes: liftCodesIn },
      ).filter((p) => p.code === "part_search_private");
      const hides = (path: string) => problems.some((p) => p.path === path);
      const named = hides("partName") || (await mentionsClient(db, guard, { text: name }));
      return {
        id,
        name: named ? "Part" : name,
        code: hides("partNumber") ? null : code,
        quantity,
        unit: hides("note") ? "pcs" : unit,
      };
    }),
  );
}

async function read(
  db: Db,
  worker: ActorContext,
  row: ReadingRow,
  deps: ReadDeps,
): Promise<AnswerDraft> {
  const { reader } = deps;
  if (row.attempts > MAX_READ_ATTEMPTS || row.answer === null) throw new GiveUp("unavailable");
  if (!reader) throw new GiveUp("not_configured");
  const pay = await payFor(
    db,
    worker,
    { id: row.id, name: READ_ANSWER_SUBSCRIBER, userId: row.createdBy, needs: NEEDS },
    deps,
  );
  const items = await outgoingItems(db, clientGuard(row.id), await selectLines(db, row.requestId));
  const call = {
    system: ANSWER_SYSTEM,
    prompt: answerPrompt(row.answer, items),
    schema: ANSWER_SCHEMA,
  };
  const { result } = await pay(
    {
      purpose: "read",
      model: reader.model,
      promptChars: call.system.length + call.prompt.length + JSON.stringify(call.schema).length,
      maxOutputTokens: READ_OUTPUT,
      maxSearches: 0,
    },
    () => reader.ask({ ...call, maxOutputTokens: READ_OUTPUT }),
  );
  assertUsable(result);
  const draft =
    result.status === "ok" ? checkAnswer(result.output, { text: row.answer, items }) : null;
  if (!draft) throw new Unusable("read");
  return draft;
}

type Outcome = Parameters<typeof finishReading>[2];

/** Reads one answer. Throws when another try is worth it; the job queue makes it. */
export async function runSupplierAnswer(
  db: Db,
  ctx: ActorContext,
  job: { payload: unknown },
  deps: ReadDeps = {},
): Promise<"done" | "skipped" | SearchFailure> {
  authorize(ctx, USE);
  const { answerId } = jobSchema.parse(job.payload);
  const started = clock(deps);
  const row = await claimReading(
    db,
    answerId,
    started,
    new Date(started.getTime() + READ_LEASE_MS),
  );
  if (!row) {
    const other = await selectReading(db, answerId);
    if (other?.leaseUntil && other.leaseUntil > started) {
      throw new StillHeld("supplier answer still held");
    }
    return "skipped";
  }
  let outcome: Outcome;
  try {
    outcome = { status: "done", draft: await read(db, ctx, row, deps) };
  } catch (error) {
    const failure = failureOf(error, row.attempts >= MAX_READ_ATTEMPTS);
    if (!failure) {
      await releaseReading(db, row);
      throw error;
    }
    outcome = { status: "failed", failure };
  }
  const saved = await save(db, ctx, row, outcome, clock(deps)).catch(async (error: unknown) => {
    // Free for the job's next try: with the lease held it would be passed over.
    await releaseReading(db, row);
    throw error;
  });
  if (!saved) return "skipped";
  return outcome.status === "failed" ? outcome.failure : "done";
}

function save(db: Db, ctx: ActorContext, row: ReadingRow, outcome: Outcome, now: Date) {
  return inTransaction(db, async (tx) => {
    if (!(await finishReading(tx, row, outcome, now))) return false;
    await recordAudit(tx, ctx, {
      action: "procurement.supplier_answer.read",
      entityType: "supplier_answer",
      entityId: row.id,
      before: null,
      after:
        outcome.status === "failed"
          ? { failure: outcome.failure }
          : { items: outcome.draft.lines.length },
    });
    return true;
  });
}

/** The worker's sweep: gives up readings left hanging and erases drafts read over 30 days ago. */
export async function sweepSupplierAnswers(
  db: Db,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<{ failed: number; erased: number }> {
  authorize(ctx, USE);
  const now = clock(deps);
  return inTransaction(db, async (tx) => {
    const done = {
      failed: await sweepStale(tx, ctx, now),
      erased: await eraseOldDrafts(tx, ago(now, KEEP_DRAFT_DAYS * DAY_MS)),
    };
    if (done.erased) {
      await recordAudit(tx, ctx, {
        action: "procurement.supplier_answer.sweep",
        entityType: "supplier_answer",
        entityId: "sweep",
        before: null,
        after: { erased: done.erased },
      });
    }
    return done;
  });
}
