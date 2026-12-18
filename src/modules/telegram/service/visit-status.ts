import { recordAudit } from "@/modules/audit";
import { actorOnBehalfOf } from "@/modules/identity";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";

import { selectTranscripts } from "../db/review";
import { insertSuggestions, lockMessage, selectSuggestionsOfMessage } from "../db/suggestions";
import {
  lockVisit,
  selectLatestInVisit,
  selectVisitMessages,
  selectVisitSuggestions,
} from "../db/visits";
import {
  parseVisitStatus,
  VISIT_STATUS_LOG_KIND,
  VISIT_STATUS_PROMPT,
  VISIT_STATUS_SCHEMA,
  type VisitStatus,
  visitReport,
} from "../engine/visit-status";
import { type FieldReportStructurer, isPermanentError } from "../ports";
import { VISIT_CLOSED } from "./visit-events";
import { botActor } from "./outbound";
import { applyNoteNow } from "./status";
import { SUGGESTION_CREATED, spendPaid } from "./structure";
import { refreshCard } from "./visits";

export { VISIT_CLOSED };
export const VISIT_STATUS_SUBSCRIBER = "telegram.visit-status";

export interface VisitStatusDeps {
  /** Unset (no ANTHROPIC_API_KEY): no extra status. */
  structurer?: FieldReportStructurer;
  now?: () => Date;
}

export type VisitStatusOutcome =
  "recorded" | "duplicate" | "skipped" | "no_words" | "no_model" | "unusable";

/**
 * After a technician closes a visit (bot v2, ADR-091, Max 2026-12-17), the
 * model reads the visit's words and picks one extra status: breakdown,
 * planned maintenance, false call or other problem. It goes into the lift's
 * history at once, written by the technician, and waits in Maintenance
 * Queries where the office may reject it. A visit that already holds a visit
 * item (Planned maintenance, False call or Rescue pressed, or a Visit done
 * from before) gets none. Only the technicians' words reach the model: no
 * lift codes, names or addresses are added.
 */
export async function classifyVisit(
  db: Db,
  deps: VisitStatusDeps,
  job: { visitId: string; eventId: string },
): Promise<{ outcome: VisitStatusOutcome; status?: VisitStatus }> {
  const now = deps.now ?? (() => new Date());
  const messages = await selectVisitMessages(db, [job.visitId]);
  const transcripts = await selectTranscripts(
    db,
    messages.map((m) => m.id),
  );
  const heard = new Map(transcripts.map((t) => [t.messageId, t.text]));
  // A voice note still being transcribed: the job runs again later (pg-boss retry).
  if (messages.some((m) => SPOKEN.has(m.kind) && !heard.has(m.id))) {
    throw new NotReady("a voice note of the visit is not transcribed yet");
  }
  const report = visitReport(
    messages.flatMap((m) => [m.text ?? "", heard.get(m.id) ?? ""]).filter(Boolean),
  );
  const done = async (outcome: VisitStatusOutcome) => {
    await db.transaction((tx) => markProcessed(tx, VISIT_STATUS_SUBSCRIBER, job.eventId));
    return { outcome };
  };
  if (!report) return done("no_words");
  if (!deps.structurer) return done("no_model");
  if ((await selectVisitSuggestions(db, job.visitId)).some(holdsVisit)) return done("skipped");
  const root = await selectLatestInVisit(db, job.visitId);
  if (!root) return done("skipped");
  // Its own report's items come first (they number from 0): the status waits for them.
  if (!root.structuredAt) throw new NotReady("the visit's last report is not sorted yet");
  if (!(await spendPaid(db, root.tgUserId, "llm", now()))) return done("unusable");

  let read: ReturnType<typeof parseVisitStatus> = null;
  try {
    const result = await deps.structurer.structure({
      system: VISIT_STATUS_PROMPT,
      report,
      schema: VISIT_STATUS_SCHEMA,
    });
    read = result.status === "ok" ? parseVisitStatus(result.output) : null;
  } catch (error) {
    if (!isPermanentError(error)) throw error;
  }
  if (!read) return done("unusable");
  const status = read;

  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, VISIT_STATUS_SUBSCRIBER, job.eventId))) {
      return { outcome: "duplicate" as const };
    }
    // Message first, then visit: the lock order of the rest of the bot.
    await lockMessage(tx, root.id);
    const visit = await lockVisit(tx, job.visitId);
    if (!visit?.closedAt) return { outcome: "skipped" as const };
    if ((await selectVisitSuggestions(tx, job.visitId)).some(holdsVisit)) {
      return { outcome: "skipped" as const };
    }
    const at = now();
    const taken = (await selectSuggestionsOfMessage(tx, root.id)).filter(
      (s) => s.origin === "structurer",
    );
    const position = taken.reduce((max, s) => Math.max(max, s.position + 1), 0);
    if (position > MAX_POSITION) return { outcome: "skipped" as const };
    const id = newId(at);
    await insertSuggestions(tx, [
      {
        id,
        messageId: root.id,
        position,
        kind: "visit",
        origin: "structurer",
        targetKind: "elevator",
        elevatorId: visit.elevatorId,
        projectId: null,
        proposal: {
          extra_status: status.status,
          summary: status.summary,
          at: visit.closedAt.toISOString(),
        },
      },
    ]);
    const bot = botActor(job.eventId, root.userId);
    await recordAudit(tx, bot, {
      action: "telegram.suggestion.create",
      entityType: "telegram_message",
      entityId: root.id,
      after: {
        kinds: ["visit"],
        extraStatus: status.status,
        model: deps.structurer?.model ?? null,
        suggestionIds: [id],
      },
    });
    await emit(tx, bot, {
      type: SUGGESTION_CREATED,
      aggregateType: "telegram_message",
      aggregateId: root.id,
      payload: { messageId: root.id, suggestionIds: [id] },
    });
    // Written by the technician who closed the visit.
    const actor = await actorOnBehalfOf(tx, {
      userId: visit.closedBy ?? root.userId,
      job: "telegram",
      requestId: job.eventId,
      now: at,
    });
    if (actor) {
      await applyNoteNow(
        { tx, now: at, requestId: job.eventId },
        actor,
        root,
        visit.elevatorId,
        { id, version: 1 },
        { kind: VISIT_STATUS_LOG_KIND[status.status], body: status.summary, at: visit.closedAt },
      );
    }
    await refreshCard(tx, visit.id);
    return { outcome: "recorded" as const, status: status.status };
  });
}

/** An item's position is 0 to 9 (`suggestion_position_ck`). */
const MAX_POSITION = 9;
const SPOKEN = new Set(["voice", "audio"]);

/** Not an error: the job is retried once the visit's words are ready. */
class NotReady extends Error {}

/** A visit item that is still alive: the visit needs no second one. */
function holdsVisit(s: { kind: string; status: string }): boolean {
  return s.kind === "visit" && s.status !== "rejected";
}
