import { selectChatById } from "../db/chats";
import { recordAudit } from "@/modules/audit";
import { actorOnBehalfOf } from "@/modules/identity";
import type { ServicingDeps } from "@/modules/servicing";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { todayInChisinau } from "@/platform/dates";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";

import { selectMessage, type Target, targetColumns, targetOf } from "../db/messages";
import {
  claimStructuring,
  insertSuggestions,
  lockMessage,
  markStructured,
  releaseStructuring,
  burstHasWords,
  selectSuggestionsOfMessage,
  selectTranscript,
  selectUnstructured,
  spendPaidCall,
} from "../db/suggestions";
import { PAID_CALLS_PER_DAY, type PaidCallKind } from "../engine/target";
import {
  buildReport,
  OUTPUT_SCHEMA,
  parseProposals,
  type Proposal,
  saysMoreThanCode,
  SYSTEM_PROMPT,
  unstructured,
} from "../engine/structure";
import { type FieldReportStructurer, isPermanentError } from "../ports";
import { saysRescue, saysStopped } from "../engine/actions";
import { selectLiveLinkByTg } from "../db/links";
import { botText } from "../engine/texts";
import { botActor, queueMessage } from "./outbound";
import { replyLocale } from "./sender";
import { applyNoteNow, applyStatusNow } from "./status";
import { selectVisitMessages, selectVisitSuggestions } from "../db/visits";
import { askForPhoto, refreshCard } from "./visits";
import { askBlocksLaunch } from "./query-actions";

/**
 * A report's words to suggestions (M5 phase 6, ADR-063, F11). Runs when a
 * message gets its target and when a voice note's transcript is ready;
 * whichever comes second does the work, once per message, and only one
 * worker at a time calls the model for it (a lease). The model gets the
 * redacted words and the kind of target only. Nothing is applied:
 * suggestions wait in the review queues (phase 8). An unusable answer, no
 * model, or a report still unsorted after two hours (the sweep: no
 * transcript, provider down) gives one "other" suggestion for the office.
 */
export const STRUCTURE_SUBSCRIBER = "telegram.structure";
export const MESSAGE_READY = "telegram.message.ready.v1";
export const SUGGESTION_CREATED = "telegram.suggestion.created.v1";

/** A worker that crashed mid-call loses its lease after this long. */
const LEASE_MS = 10 * 60_000;
/** Reports unsorted this long are handed to the office as they are. */
const SWEEP_AFTER_MS = 2 * 3_600_000;

export interface StructureDeps {
  /** Unset (no ANTHROPIC_API_KEY): every report becomes one "other" suggestion. */
  structurer?: FieldReportStructurer;
  now?: () => Date;
  /** Servicing's closed-month lock: a stop the technician reported shows at once. */
  servicing?: ServicingDeps;
}

export type StructureOutcome = "structured" | "waiting" | "nothing" | "busy" | "done" | "duplicate";

const SPOKEN = new Set(["voice", "audio"]);

class OverLimit extends Error {}

/**
 * Spends one paid provider call for a sender (M5 phase 10): false once the
 * sender or everyone together reached today's limit. Call it right before
 * the provider call; a refused call is never made.
 */
export async function spendPaid(
  db: Db,
  tgUserId: number,
  kind: PaidCallKind,
  now: Date,
): Promise<boolean> {
  const limits = {
    sender: PAID_CALLS_PER_DAY.sender[kind],
    everyone: PAID_CALLS_PER_DAY.everyone[kind],
  };
  try {
    return await db.transaction(async (tx) => {
      const spent = await spendPaidCall(tx, { tgUserId, day: todayInChisinau(now), kind }, limits);
      // The sender's count must not keep a call the daily total refused.
      if (!spent) throw new OverLimit();
      return true;
    });
  } catch (error) {
    if (error instanceof OverLimit) return false;
    throw error;
  }
}

/** Worker handler for `telegram.message.ready.v1` and `telegram.transcript.ready.v1`. */
export async function structureMessage(
  db: Db,
  deps: StructureDeps,
  job: { messageId: string; eventId: string },
): Promise<{ outcome: StructureOutcome; count?: number }> {
  return structureReport(db, deps, job.messageId, { requestId: job.eventId, eventId: job.eventId });
}

/**
 * The sweep (worker interval): reports with a target that are still unsorted
 * after two hours go to the office as one "other" suggestion each, without
 * the model. Answers how many were handed over.
 */
export async function sweepUnstructuredReports(
  db: Db,
  deps: { now?: () => Date } = {},
): Promise<number> {
  const now = deps.now ?? (() => new Date());
  const at = now();
  const ids = await selectUnstructured(db, {
    createdBefore: new Date(at.getTime() - SWEEP_AFTER_MS),
    claimStaleBefore: new Date(at.getTime() - LEASE_MS),
    limit: 20,
  });
  let handed = 0;
  for (const id of ids) {
    const result = await structureReport(db, { now }, id, {
      requestId: newId(at),
      fallback: "timeout",
    });
    if (result.outcome === "structured") handed += 1;
  }
  return handed;
}

async function structureReport(
  db: Db,
  deps: StructureDeps,
  messageId: string,
  options: { requestId: string; eventId?: string; fallback?: string },
): Promise<{ outcome: StructureOutcome; count?: number }> {
  const now = deps.now ?? (() => new Date());
  const row = await selectMessage(db, messageId);
  const target = row ? targetOf(row) : null;
  if (!row || !target || row.structuredAt) return { outcome: "done" };

  const parts = [row.text?.trim() ?? ""];
  let heard = true;
  if (SPOKEN.has(row.kind)) {
    const transcript = await selectTranscript(db, row.id);
    if (transcript) parts.push(transcript.text.trim());
    else heard = false;
  }
  // The transcript's own event runs this again (or the sweep, if it never comes).
  if (!heard && !options.fallback) return { outcome: "waiting" };
  const report = parts.filter(Boolean).join("\n");
  const actor = botActor(options.requestId, row.userId);

  // Photos or a video without words: shown to the office as one "media" item,
  // unless they join a burst whose words make their own report (which shows them).
  const photosOnly = !report && !SPOKEN.has(row.kind);
  // A shared location only finds the lift; a visit's photos show under its one query.
  // A lift's code alone ("BO 1234 P 2") only opens the visit: the card shows it, the office needs
  // no "the report only has the code" item (Max 2026-12-14).
  // A voice note nobody could hear still goes to the office, whatever its caption.
  const codeOnly = heard && !photosOnly && report !== "" && !saysMoreThanCode(report);
  if (
    row.kind === "location" ||
    // An address typed as the answer to "which lift?" only picked the lift (CRM revision 2 T1).
    row.answersQuestion ||
    codeOnly ||
    // A rescue the bot already recorded and closed: nothing for the office (CRM revision 2 T1).
    (row.text !== null && saysRescue(row.text) && (await rescueRecorded(db, row.id))) ||
    (photosOnly &&
      (row.burstRootId ||
        (await burstHasWords(db, row.id)) ||
        (row.visitId !== null && (await visitHasReport(db, row.visitId, row.id)))))
  ) {
    return db.transaction(async (tx) => {
      if (options.eventId && !(await markProcessed(tx, STRUCTURE_SUBSCRIBER, options.eventId))) {
        return { outcome: "duplicate" as const };
      }
      const locked = await lockMessage(tx, row.id);
      if (locked && !locked.structuredAt) await markStructured(tx, row.id, now());
      return { outcome: "nothing" as const };
    });
  }

  const at = now();
  const won = await db.transaction((tx) =>
    claimStructuring(tx, row.id, at, new Date(at.getTime() - LEASE_MS)),
  );
  if (!won) return { outcome: "busy" };

  let proposals: Proposal[];
  try {
    proposals = photosOnly
      ? [{ kind: "media", proposal: {} }]
      : options.fallback
        ? [unstructured(report, heard ? options.fallback : "no_transcript")]
        : await propose(deps.structurer, report, target.kind, row.sentAt, heard, () =>
            spendPaid(db, row.tgUserId, "llm", now()),
          );
  } catch (error) {
    await db.transaction((tx) => releaseStructuring(tx, row.id));
    throw error;
  }

  const result = await db.transaction(async (tx) => {
    if (options.eventId && !(await markProcessed(tx, STRUCTURE_SUBSCRIBER, options.eventId))) {
      return { outcome: "duplicate" as const };
    }
    const locked = await lockMessage(tx, row.id);
    const lockedTarget = locked ? targetOf(locked) : null;
    if (!locked || !lockedTarget || locked.structuredAt) return { outcome: "done" as const };
    // A reviewer moved the report meanwhile: sort it again for its new target.
    if (lockedTarget.kind !== target.kind) return { outcome: "retarget" as const };
    // Max 2026-12-14: a visit is one query. News the visit already has (a stop, a return,
    // a visit, its photos) is not proposed again.
    const visitItems = locked.visitId ? await selectVisitSuggestions(tx, locked.visitId) : [];
    const known = new Set(visitItems.filter((s) => s.status !== "rejected").map((s) => s.kind));
    const said = new Set(
      visitItems
        .filter(
          (s) =>
            s.status !== "rejected" &&
            (s.proposal as { unstructured?: unknown }).unstructured !== true,
        )
        .flatMap((s) => sayingsOf(s.proposal)),
    );
    const fresh = proposals.filter(
      (p) =>
        !(ONCE_PER_VISIT.has(p.kind) && known.has(p.kind)) &&
        // A note that only repeats what the visit already has ("перегорел контактор") is dropped.
        // A report the model couldn't read always reaches the office as it is.
        !(
          p.kind === "other" &&
          p.proposal.unstructured !== true &&
          sayingsOf(p.proposal).some((w) => said.has(w))
        ),
    );
    // Positions follow any model item the report already has (a visit's extra status, bot v2).
    const first = (await selectSuggestionsOfMessage(tx, locked.id))
      .filter((s) => s.origin === "structurer")
      .reduce((max, s) => Math.max(max, s.position + 1), 0);
    const rows = fresh.map((p, i) => ({
      id: newId(now()),
      messageId: locked.id,
      position: first + i,
      kind: p.kind,
      origin: "structurer",
      ...targetColumns(lockedTarget),
      proposal: p.proposal,
    }));
    if (rows.length > 0) await insertSuggestions(tx, rows);
    await markStructured(tx, locked.id, now());
    await recordAudit(tx, actor, {
      action: "telegram.suggestion.create",
      entityType: "telegram_message",
      entityId: locked.id,
      after: {
        kinds: fresh.map((p) => p.kind),
        model: options.fallback || photosOnly ? null : (deps.structurer?.model ?? null),
        unstructured: fresh.some((p) => p.proposal.unstructured === true),
      },
    });
    await emit(tx, actor, {
      type: SUGGESTION_CREATED,
      aggregateType: "telegram_message",
      aggregateId: locked.id,
      payload: { messageId: locked.id, suggestionIds: rows.map((r) => r.id) },
    });
    await applyReportedStop(tx, deps, options.requestId, locked, lockedTarget, rows, report, now());
    await applyNotesNow(tx, options.requestId, locked, lockedTarget, rows, now());
    for (const r of rows) await askForPhoto(tx, locked, r);
    // An installer's problem on a project: does it block the launch? (CRM revision 2 T3, ADR-090)
    await askBlocksLaunch(tx, locked, rows);
    if (locked.visitId) await refreshCard(tx, locked.visitId);
    if (lockedTarget.kind === "none") await tellGeneralItems(tx, locked, rows);
    return { outcome: "structured" as const, count: rows.length };
  });
  if (result.outcome === "retarget") {
    await db.transaction((tx) => releaseStructuring(tx, row.id));
    throw new Error("the report's target changed while it was being sorted; retrying");
  }
  return result;
}

/**
 * A technician who writes that the lift is stopped has set it out of service
 * (Max, 2026-12-14): the model's stop is recorded at once as a reported stop,
 * with the technician's own permissions. The Head of Servicing still decides
 * in Stops To Confirm whether the days leave the bill.
 */
async function applyReportedStop(
  tx: Parameters<Parameters<Db["transaction"]>[0]>[0],
  deps: StructureDeps,
  requestId: string,
  locked: NonNullable<Awaited<ReturnType<typeof lockMessage>>>,
  target: Target,
  rows: { id: string; kind: string; proposal: Record<string, unknown> }[],
  report: string,
  at: Date,
): Promise<void> {
  if (target.kind !== "elevator" || !deps.servicing || !locked.userId) return;
  const stop = rows.find((r) => r.kind === "idle_start" && r.proposal.unstructured !== true);
  // The model's reading alone doesn't stop a lift: the technician's own words must say so.
  if (!stop || !saysStopped(report)) return;
  const actor = await actorOnBehalfOf(tx, {
    userId: locked.userId,
    job: "telegram",
    requestId,
    now: at,
  });
  if (!actor) return;
  const reason = typeof stop.proposal.reason === "string" ? stop.proposal.reason : null;
  const summary = typeof stop.proposal.summary === "string" ? stop.proposal.summary : null;
  await applyStatusNow(
    { tx, now: at, requestId, servicing: deps.servicing },
    actor,
    locked,
    target.elevatorId,
    "stopped",
    { id: stop.id, version: 1 },
    (reason ?? summary)?.slice(0, 500) ?? null,
  );
}

/**
 * A maintenance technician's notes go into the lift's history at once (bot
 * v2, ADR-091); the office may still reject them. A report the model could
 * not read waits for the office as it is.
 */
async function applyNotesNow(
  tx: Parameters<Parameters<Db["transaction"]>[0]>[0],
  requestId: string,
  locked: NonNullable<Awaited<ReturnType<typeof lockMessage>>>,
  target: Target,
  rows: { id: string; kind: string; proposal: Record<string, unknown> }[],
  at: Date,
): Promise<void> {
  const notes = rows.filter((r) => r.kind === "other" && r.proposal.unstructured !== true);
  if (target.kind !== "elevator" || !locked.userId || notes.length === 0) return;
  if ((await selectChatById(tx, locked.chatId))?.context !== "maintenance") return;
  const actor = await actorOnBehalfOf(tx, {
    userId: locked.userId,
    job: "telegram",
    requestId,
    now: at,
  });
  if (!actor) return;
  for (const note of notes) {
    const summary = typeof note.proposal.summary === "string" ? note.proposal.summary : null;
    await applyNoteNow(
      { tx, now: at, requestId },
      actor,
      locked,
      target.elevatorId,
      { id: note.id, version: 1 },
      { kind: "note", body: summary ?? locked.text, at: locked.sentAt },
    );
  }
}

/** Kinds a visit holds once: a second report of the same news adds nothing. */
const ONCE_PER_VISIT = new Set<string>(["idle_start", "idle_end", "visit", "media"]);

/** An item's words (reason, part, summary), folded for comparing: "Перегорел контактор." = "перегорел контактор". */
function sayingsOf(proposal: unknown): string[] {
  const p = (proposal ?? {}) as Record<string, unknown>;
  return [p.reason, p.part_name, p.summary].flatMap((v) => {
    if (typeof v !== "string") return [];
    const folded = v
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    return folded.length >= 3 ? [folded] : [];
  });
}

/** Whether a visit has another report with words or a suggestion already (photos show there). */
async function visitHasReport(db: DbExecutor, visitId: string, except: string): Promise<boolean> {
  const messages = await selectVisitMessages(db, [visitId]);
  const said = (m: (typeof messages)[number]) =>
    m.id !== except && m.kind !== "location" && !m.answersQuestion && (m.text ?? "").trim();
  if (messages.some(said)) {
    return true;
  }
  return (await selectVisitSuggestions(db, visitId)).length > 0;
}

async function propose(
  structurer: FieldReportStructurer | undefined,
  report: string,
  targetKind: Target["kind"],
  sentAt: Date,
  heard: boolean,
  spend: () => Promise<boolean>,
): Promise<Proposal[]> {
  if (!report) return [unstructured("", heard ? "no_speech" : "no_transcript")];
  if (!structurer) return [unstructured(report, "no_structurer")];
  if (!(await spend())) return [unstructured(report, "daily_limit")];
  let result;
  try {
    result = await structurer.structure({
      system: SYSTEM_PROMPT,
      report: buildReport({ text: report, targetKind, sentAt }),
      schema: OUTPUT_SCHEMA,
    });
  } catch (error) {
    // A request the API refuses for good (the input itself) must not hold the report back.
    if (isPermanentError(error)) return [unstructured(report, "llm_error")];
    throw error;
  }
  if (result.status === "unusable") return [unstructured(report, result.reason)];
  return parseProposals(result.output, { reportText: report, targetKind, sentAt });
}

/** Whether the bot recorded this report as a rescue (its button suggestion, applied). */
async function rescueRecorded(db: Db, messageId: string): Promise<boolean> {
  return (await selectSuggestionsOfMessage(db, messageId)).some(
    (s) =>
      s.origin === "button" &&
      s.status === "confirmed" &&
      (s.proposal as { button?: unknown } | null)?.button === "rescue",
  );
}

/** Longest line of one item in the "sent to the office" message. */
const MAX_ITEM_LINE = 200;

/**
 * A report with no lift or project has no live card (Max 2026-12-20: "the
 * bot made no card for the part with its description"): once it is sorted,
 * the sender is told in reply what went to the office, a part with its name
 * and quantity, a note with its summary.
 */
async function tellGeneralItems(
  tx: DbExecutor,
  report: {
    id: string;
    chatId: string;
    tgMessageId: number;
    tgUserId: number;
    text: string | null;
    forwarded: boolean;
  },
  rows: readonly { kind: string; proposal: Record<string, unknown> }[],
): Promise<void> {
  const lines = rows
    .map((r) => itemLine(r.kind, r.proposal))
    .filter((line): line is string => line !== null);
  if (lines.length === 0) return;
  const chat = await selectChatById(tx, report.chatId);
  const link = await selectLiveLinkByTg(tx, report.tgUserId);
  if (!chat || !link) return;
  const t = botText(replyLocale(link, { text: report.text, forwarded: report.forwarded }));
  const part = rows.some((r) => r.kind === "part");
  await queueMessage(tx, {
    cause: ["general-items", report.id],
    tgChatId: chat.tgChatId,
    replyTo: report.tgMessageId,
    text: t(part ? "generalItemsPart" : "generalItems", { items: lines.join("\n") }),
  });
}

function itemLine(kind: string, proposal: Record<string, unknown>): string | null {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  // Cut by characters, not UTF-16 units, so an emoji in a name stays whole.
  const clip = (line: string) => Array.from(line).slice(0, MAX_ITEM_LINE).join("");
  if (kind === "part") {
    // The structurer stores the part's name as `name` (engine/structure.ts).
    const name = text(proposal.name) ?? text(proposal.summary);
    if (!name) return null;
    const summary = text(proposal.summary);
    const said = summary && summary !== name ? ` (${summary})` : "";
    const amount = Number(proposal.quantity);
    const quantity =
      proposal.quantity !== null && Number.isFinite(amount) && amount > 0 ? ` × ${amount}` : "";
    const unit = quantity ? (text(proposal.unit) ?? "") : "";
    return clip(`${`📦 ${name}${quantity} ${unit}`.trim()}${said}`);
  }
  const summary = text(proposal.summary);
  return summary ? clip(`📝 ${summary}`) : null;
}
