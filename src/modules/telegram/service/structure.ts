import { recordAudit } from "@/modules/audit";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";

import { selectMessage, targetOf } from "../db/messages";
import {
  insertSuggestions,
  lockMessage,
  markStructured,
  selectTranscript,
} from "../db/suggestions";
import {
  buildReport,
  OUTPUT_SCHEMA,
  parseProposals,
  type Proposal,
  SYSTEM_PROMPT,
  unstructured,
} from "../engine/structure";
import type { FieldReportStructurer } from "../ports";
import { botActor } from "./outbound";

/**
 * A report's words to suggestions (M5 phase 6, ADR-063, F11). Runs when a
 * message gets its target and when a voice note's transcript is ready;
 * whichever comes second does the work, once per message. The model gets
 * the text and the kind of target only. Nothing is applied: suggestions
 * wait in the review queues (phase 8). An answer that can't be used, or no
 * model configured, gives one "other" suggestion for the office to read.
 */
export const STRUCTURE_SUBSCRIBER = "telegram.structure";
export const MESSAGE_READY = "telegram.message.ready.v1";
export const SUGGESTION_CREATED = "telegram.suggestion.created.v1";

export interface StructureDeps {
  /** Unset (no ANTHROPIC_API_KEY): every report becomes one "other" suggestion. */
  structurer?: FieldReportStructurer;
  now?: () => Date;
}

export type StructureOutcome = "structured" | "waiting" | "nothing" | "done" | "duplicate";

const SPOKEN = new Set(["voice", "audio"]);

/** Worker handler for `telegram.message.ready.v1` and `telegram.transcript.ready.v1`. */
export async function structureMessage(
  db: Db,
  deps: StructureDeps,
  job: { messageId: string; eventId: string },
): Promise<{ outcome: StructureOutcome; count?: number }> {
  const now = deps.now ?? (() => new Date());
  const row = await selectMessage(db, job.messageId);
  const target = row ? targetOf(row) : null;
  if (!row || !target || row.structuredAt) return { outcome: "done" };

  const parts = [row.text?.trim() ?? ""];
  if (SPOKEN.has(row.kind)) {
    const heard = await selectTranscript(db, row.id);
    // The transcript's own event runs this again.
    if (!heard) return { outcome: "waiting" };
    parts.push(heard.text.trim());
  }
  const report = parts.filter(Boolean).join("\n");
  // A photo or video without words has nothing to sort (its media is reviewed in phase 8).
  if (!report && !SPOKEN.has(row.kind)) return { outcome: "nothing" };

  const proposals = await propose(deps.structurer, report, target.kind, row.sentAt);
  const actor = botActor(job.eventId, row.userId);
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, STRUCTURE_SUBSCRIBER, job.eventId))) {
      return { outcome: "duplicate" as const };
    }
    const locked = await lockMessage(tx, row.id);
    const lockedTarget = locked ? targetOf(locked) : null;
    if (!locked || !lockedTarget || locked.structuredAt) return { outcome: "done" as const };
    const ids = proposals.map(() => newId(now()));
    await insertSuggestions(
      tx,
      proposals.map((p, position) => ({
        id: ids[position]!,
        messageId: locked.id,
        position,
        kind: p.kind,
        origin: "structurer",
        targetKind: lockedTarget.kind,
        elevatorId: lockedTarget.kind === "elevator" ? lockedTarget.elevatorId : null,
        projectId: lockedTarget.kind === "project" ? lockedTarget.projectId : null,
        proposal: p.proposal,
      })),
    );
    await markStructured(tx, locked.id, now());
    await recordAudit(tx, actor, {
      action: "telegram.suggestion.create",
      entityType: "telegram_message",
      entityId: locked.id,
      after: {
        kinds: proposals.map((p) => p.kind),
        model: deps.structurer?.model ?? null,
        unstructured: proposals.some((p) => p.proposal.unstructured === true),
      },
    });
    await emit(tx, actor, {
      type: SUGGESTION_CREATED,
      aggregateType: "telegram_message",
      aggregateId: locked.id,
      payload: { messageId: locked.id, suggestionIds: ids },
    });
    return { outcome: "structured" as const, count: proposals.length };
  });
}

async function propose(
  structurer: FieldReportStructurer | undefined,
  report: string,
  targetKind: "elevator" | "project" | "none",
  sentAt: Date,
): Promise<Proposal[]> {
  if (!report) return [unstructured("", "no_speech")];
  if (!structurer) return [unstructured(report, "no_structurer")];
  let result;
  try {
    result = await structurer.structure({
      system: SYSTEM_PROMPT,
      report: buildReport({ text: report, targetKind, sentAt }),
      schema: OUTPUT_SCHEMA,
    });
  } catch (error) {
    // A request the API refuses for good (bad key, bad schema) must not hold reports back.
    if (error instanceof Error && "permanent" in error && error.permanent === true) {
      return [unstructured(report, "llm_error")];
    }
    throw error;
  }
  if (result.status === "unusable") return [unstructured(report, result.reason)];
  return parseProposals(result.output, { reportText: report, targetKind, sentAt });
}
