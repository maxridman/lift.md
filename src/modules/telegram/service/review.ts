import { newId } from "@/platform/ids";
import { loggedEntryOf } from "./status";
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { transferFiles } from "@/modules/documents";
import { createRequest } from "@/modules/procurement";
import { getProject, recordFieldReport, type Stage } from "@/modules/projects";
import { matchElevators } from "@/modules/register";
import {
  addServiceLogEntry,
  attachLogFiles,
  removeServiceLogEntry,
  confirmIdlePeriod,
  endIdlePeriod,
  getOpenIdlePeriod,
  IDLE_REASONS,
  recordIdlePeriod,
  recordSparePart,
  replaceIdlePeriod,
  type ServicingDeps,
} from "@/modules/servicing";
import {
  type ActorContext,
  authorize,
  can,
  type PermissionCode,
  systemActor,
} from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { DbExecutor } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import { selectLiveLinkByTg } from "../db/links";
import { targetOf } from "../db/messages";
import { hasPendingHistorySibling } from "../db/suggestions";
import {
  countPendingInSection,
  lockSuggestion,
  type Section,
  sectionOf,
  selectBurstMedia,
  selectVisitMedia,
  selectPendingInSection,
  selectSenderNames,
  selectTranscripts,
  updateSuggestion,
} from "../db/review";
import { stopReasonOf, visitLogKind } from "../engine/actions";
import { linkLocale, botText } from "../engine/texts";
import { QUERIES_LIMIT, rejectSuggestionSchema, reviewFormSchema, sectionSchema } from "../schemas";
import { queueMessage } from "./outbound";
import { refreshCard } from "./visits";
import { selectVisitMessages } from "../db/visits";
import { cardExtras, type QueryQuestion, type QueryTaskView } from "./query-actions";

/**
 * Maintenance Queries and Installation Queries (M5 phase 8, ADR-063, F7,
 * F13): the office confirms or rejects each suggestion from the field.
 * Confirming applies it through the owning module's own service, as the
 * reviewer, in the same transaction as the decision; the target module
 * checks its own permission (a reviewer without it is refused) and its own
 * rules (an overlapping stop is refused with its reason). The sender gets
 * a reply either way.
 */
export const SUGGESTION_DECIDED = "telegram.suggestion.decided.v1";

export const PERMISSION: Record<Section, PermissionCode> = {
  maintenance: "telegram.review.maintenance",
  installation: "telegram.review.installation",
};

export interface QueryItem {
  id: string;
  version: number;
  /** What confirming applies to (the suggestion's own target, which the report may since have changed). */
  targetKind: "elevator" | "project" | "none";
  kind: string;
  origin: string;
  proposal: Record<string, unknown>;
  /** An installation problem: the installer said it blocks the launch, or not (null: not asked or no answer). */
  blocksLaunch: boolean | null;
}

/** One message of a report group: what was written or said, by whom, when. */
export interface QueryEntry {
  messageId: string;
  sentAt: Date;
  text: string | null;
  transcript: string | null;
  senderName: string | null;
}

export interface QueryReport {
  messageId: string;
  /** The visit the report belongs to; its other messages are in `entries`. */
  visitId: string | null;
  /** Every message with words in the group, oldest first (a visit's, or the report's own). */
  entries: QueryEntry[];
  sentAt: Date;
  kind: string;
  text: string | null;
  transcript: string | null;
  chatTitle: string | null;
  privateChat: boolean;
  senderName: string | null;
  target:
    | { kind: "elevator"; elevatorId: string }
    | { kind: "project"; projectId: string }
    | { kind: "none" };
  /** Each file with who sent it and when (a voice note shows its speaker). */
  media: {
    id: string;
    kind: string;
    fileId: string | null;
    status: string;
    sentAt: Date;
    senderName: string | null;
  }[];
  suggestions: QueryItem[];
  /** Ask on the card (ADR-090): the office's questions in Telegram and the answers. */
  questions: QueryQuestion[];
  /** Make Task on the card (ADR-090): the tasks made from it that the reviewer may see. */
  tasks: QueryTaskView[];
}

/**
 * Refuses an actor holding neither review permission before any input or
 * database work; the section's own permission is checked once it is known.
 */
export function authorizeReviewer(ctx: ActorContext): void {
  if (!can(ctx, PERMISSION.maintenance) && !can(ctx, PERMISSION.installation)) {
    authorize(ctx, PERMISSION.maintenance);
  }
}

/**
 * The pending suggestions of one section, grouped by report, oldest report
 * first. A visit's reports are one group (Max 2026-12-14): its words, voice
 * notes and photos together, with every suggestion its reports made.
 */
export async function listQueries(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof sectionSchema>,
): Promise<{ reports: QueryReport[]; full: boolean }> {
  authorizeReviewer(ctx);
  const { section } = sectionSchema.parse(input);
  authorize(ctx, PERMISSION[section]);
  const rows = await selectPendingInSection(db, section, QUERIES_LIMIT);
  const visitIds = [
    ...new Set(rows.flatMap((r) => (r.message.visitId ? [r.message.visitId] : []))),
  ];
  const visitMessages = await selectVisitMessages(db, visitIds);
  const allMessages = [...rows.map((r) => r.message), ...visitMessages];
  const messageIds = [...new Set(allMessages.map((m) => m.id))];
  const [transcripts, files, visitFiles] = await Promise.all([
    selectTranscripts(db, messageIds),
    selectBurstMedia(db, [
      ...new Set(
        rows.filter((r) => !r.message.visitId).map((r) => r.message.burstRootId ?? r.message.id),
      ),
    ]),
    selectVisitMedia(db, visitIds),
  ]);
  // Senders of the words and of each file (a voice note names who spoke, CRM revision 2 PR G).
  const names = await selectSenderNames(db, [
    ...new Set([...allMessages, ...files, ...visitFiles].map((m) => m.tgUserId)),
  ]);
  const nameOf = new Map(names.map((n) => [n.tgUserId, n.name]));
  const transcriptOf = (id: string) => transcripts.find((t) => t.messageId === id)?.text ?? null;
  const entryOf = (m: (typeof allMessages)[number]): QueryEntry => ({
    messageId: m.id,
    sentAt: m.sentAt,
    text: m.text,
    transcript: transcriptOf(m.id),
    senderName: nameOf.get(m.tgUserId) ?? null,
  });
  const reports = new Map<string, QueryReport>();
  for (const { suggestion: s, message: m, chatTitle, chatKind } of rows) {
    const key = m.visitId ?? m.id;
    let report = reports.get(key);
    if (!report) {
      const members = m.visitId ? visitMessages.filter((v) => v.visitId === m.visitId) : [m];
      const first = members[0] ?? m;
      report = {
        messageId: m.id,
        visitId: m.visitId,
        sentAt: first.sentAt,
        kind: m.kind,
        text: m.text,
        transcript: transcriptOf(m.id),
        entries: members
          .map(entryOf)
          .filter((e) => (e.text ?? "").trim() || (e.transcript ?? "").trim()),
        chatTitle,
        privateChat: chatKind === "private",
        senderName: nameOf.get(first.tgUserId) ?? null,
        target: targetOf(m) ?? { kind: "none" },
        media: (m.visitId
          ? visitFiles.filter((f) => f.visitId === m.visitId)
          : files.filter((f) => f.rootId === (m.burstRootId ?? m.id))
        ).map(({ id, kind, fileId, status, sentAt, tgUserId }) => ({
          id,
          kind,
          fileId,
          status,
          sentAt,
          senderName: nameOf.get(tgUserId) ?? null,
        })),
        suggestions: [],
        questions: [],
        tasks: [],
      };
      reports.set(key, report);
    }
    report.suggestions.push({
      id: s.id,
      version: s.version,
      targetKind: s.targetKind as QueryItem["targetKind"],
      kind: s.kind,
      origin: s.origin,
      proposal: (s.proposal ?? {}) as Record<string, unknown>,
      blocksLaunch: s.blocksLaunch,
    });
  }
  const extras = await cardExtras(
    db,
    ctx,
    [...reports.values()].map((r) => ({ messageId: r.messageId, visitId: r.visitId })),
  );
  const shown = [...reports.values()].map((r) => ({
    ...r,
    ...(extras.get(r.visitId ?? r.messageId) ?? {}),
  }));
  return { reports: shown, full: rows.length >= QUERIES_LIMIT };
}

/** The number of pending suggestions in a section (the menu badge). */
export async function countQueries(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof sectionSchema>,
): Promise<number> {
  authorizeReviewer(ctx);
  const { section } = sectionSchema.parse(input);
  authorize(ctx, PERMISSION[section]);
  return countPendingInSection(db, section);
}

/** The confirm input; the stop reason is checked against servicing's list here. */
export const confirmSuggestionSchema = reviewFormSchema.extend({
  idleReason: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.enum(IDLE_REASONS).nullish(),
  ),
});

export interface ReviewDeps {
  now?: () => Date;
  /** Servicing's dependencies (the closed-month lock), wired by composition. */
  servicing: ServicingDeps;
}

/** The proposal is model output: a field of the wrong shape is dropped, never fatal. */
const proposalSchema = z
  .object({
    summary: z.string().nullish().catch(null),
    reason: z.string().nullish().catch(null),
    at: z.string().nullish().catch(null),
    part_name: z.string().nullish().catch(null),
    quantity: z.number().nullish().catch(null),
    unit: z.string().nullish().catch(null),
  })
  .loose()
  .catch({});

/** How far back a model-read time may place what happened (else the report's own time). */
const MAX_BACKDATE_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_UNIT = 10;

export interface Decided {
  outcome: "confirmed" | "already";
  appliedRef: string | null;
}

/**
 * Applies a "Lift stopped" suggestion. The technician's stop is usually open
 * already (applied at once, Max 2026-12-14): confirming takes that stop, with
 * the day and reason the reviewer chose (a changed stop is replaced, so the
 * audit keeps both), instead of opening a second one. The Head of Servicing's
 * billing confirmation goes with it when the reviewer may give it.
 */
async function confirmStop(
  tx: DbExecutor,
  ctx: ActorContext,
  servicing: ServicingDeps,
  input: {
    elevatorId: string;
    day: string | null;
    fallbackDay: string;
    reason: (typeof IDLE_REASONS)[number] | null;
    /** The reason the technician's report gives (🔴 broken, 🟠 no power / other). */
    suggested: (typeof IDLE_REASONS)[number];
    note: string | null;
  },
): Promise<string> {
  const mayConfirm = can(ctx, "servicing.idle.confirm");
  const open = await getOpenIdlePeriod(tx, ctx, { elevatorId: input.elevatorId });
  if (!open) {
    const { id } = await recordIdlePeriod(
      tx,
      ctx,
      {
        elevatorId: input.elevatorId,
        from: input.day ?? input.fallbackDay,
        reason: input.reason ?? input.suggested,
        note: input.note,
      },
      servicing,
    );
    if (mayConfirm) await confirmIdlePeriod(tx, ctx, { idlePeriodId: id }, servicing);
    return id;
  }
  const changed =
    (input.reason !== null && input.reason !== open.reason) ||
    (input.day !== null && input.day !== open.from);
  if (open.status !== "reported") {
    // A billed (confirmed) stop is changed in Stops To Confirm, not from a report.
    if (changed) throw new Conflict("idle_already_open");
    return open.id;
  }
  let id = open.id;
  if (changed && mayConfirm) {
    ({ id } = await replaceIdlePeriod(
      tx,
      ctx,
      {
        idlePeriodId: open.id,
        reason: "Corrected when the Telegram report was confirmed",
        replacement: {
          from: input.day ?? open.from,
          reason: input.reason ?? (open.reason as (typeof IDLE_REASONS)[number]),
          note: input.note,
        },
      },
      servicing,
    ));
  }
  if (mayConfirm) await confirmIdlePeriod(tx, ctx, { idlePeriodId: id }, servicing);
  return id;
}

/** Confirms a suggestion: applies it, records the decision and tells the sender. */
export async function confirmSuggestion(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof confirmSuggestionSchema>,
  deps: ReviewDeps,
): Promise<Decided> {
  authorizeReviewer(ctx);
  const data = confirmSuggestionSchema.parse(input);
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx): Promise<Decided> => {
    const row = await lockSuggestion(tx, data.id);
    if (!row) throw new NotFound();
    authorize(ctx, PERMISSION[sectionOf(row.suggestion.targetKind, row.chat.context)]);
    const s = row.suggestion;
    // A second confirm (a double click, a retry) changes nothing.
    if (s.status === "confirmed") return { outcome: "already", appliedRef: s.appliedRef };
    if (s.status !== "pending") throw new Conflict("suggestion_decided");
    if (s.version !== data.version) throw new Conflict("stale_version");
    const proposal = proposalSchema.parse(s.proposal ?? {});
    const at = boundedAt(proposal.at, row.message.sentAt);
    const day = data.day ?? todayInChisinau(at);
    const suggested = proposal.summary?.trim() || row.message.text?.trim() || null;
    const text = data.text ?? suggested?.slice(0, 2000) ?? null;
    const source = { kind: "telegram" as const, ref: row.message.id };
    const servicing = { ...deps.servicing, source };
    let appliedRef: string | null = null;
    // Photos and videos taken into the history, and those left behind.
    let media: { moved: number; left: number } | null = null;
    if (
      (s.targetKind === "elevator" && !s.elevatorId) ||
      (s.targetKind === "project" && !s.projectId)
    ) {
      throw new Conflict("target_missing");
    }

    if (s.targetKind === "elevator" && s.elevatorId) {
      const elevatorId = s.elevatorId;
      switch (s.kind) {
        case "idle_start": {
          const id = await confirmStop(tx, ctx, servicing, {
            elevatorId,
            day: data.day ?? null,
            fallbackDay: day,
            reason: data.idleReason ?? null,
            suggested: stopReasonOf(s.proposal),
            note: text,
          });
          appliedRef = `servicing.idle_period:${id}`;
          break;
        }
        case "idle_end": {
          const open = await getOpenIdlePeriod(tx, ctx, { elevatorId });
          if (!open) throw new Conflict("no_open_stop");
          await endIdlePeriod(tx, ctx, { idlePeriodId: open.id, returnedOn: day }, servicing);
          appliedRef = `servicing.idle_period:${open.id}`;
          break;
        }
        case "part": {
          const partName = data.partName ?? proposal.part_name ?? text;
          if (!partName) throw new Conflict("part_name_required");
          // The photo of the part goes with it to the purchase request (CRM revision 1,
          // remark 2), unless a visit or note of the same report still waits to take
          // the photos into the lift's history: that record keeps them.
          const sibling = await hasPendingHistorySibling(tx, {
            suggestionId: s.id,
            visitId: row.message.visitId,
            rootId: row.message.burstRootId ?? row.message.id,
          });
          const taken = sibling
            ? { moved: [] as string[], left: 0 }
            : await takeReportMedia(tx, ctx, row.message, "servicing");
          media = { moved: taken.moved.length, left: taken.left };
          const { id } = await recordSparePart(
            tx,
            ctx,
            {
              elevatorId,
              installedOn: day,
              partName: partName.slice(0, 200),
              quantity: data.quantity ?? quantityOf(proposal.quantity),
              unit: data.unit ?? proposal.unit?.trim().slice(0, MAX_UNIT) ?? "buc",
            },
            { ...servicing, transferredFileIds: taken.moved },
          );
          appliedRef = `servicing.spare_part_charge:${id}`;
          break;
        }
        case "visit":
        case "other":
        case "media": {
          const taken = await takeReportMedia(tx, ctx, row.message, "servicing");
          media = { moved: taken.moved.length, left: taken.left };
          const transferredFileIds = taken.moved;
          // Already in the history (bot v2: written at once): its photos follow it now.
          const entryId = loggedEntryOf(s.appliedRef);
          if (
            entryId &&
            (await attachLogFiles(tx, ctx, { entryId, elevatorId }, { transferredFileIds }))
          ) {
            appliedRef = s.appliedRef;
            break;
          }
          const { id } = await addServiceLogEntry(
            tx,
            ctx,
            {
              elevatorId,
              kind: s.kind === "visit" ? visitLogKind(s.proposal) : "note",
              occurredAt: at.toISOString(),
              body: text,
            },
            { source, transferredFileIds },
          );
          appliedRef = `servicing.service_log_entry:${id}`;
          break;
        }
        default:
          throw new Conflict("kind_not_for_target");
      }
    } else if (s.targetKind === "project" && s.projectId) {
      const projectId = s.projectId;
      // The project's lift, when the installer named one (bot v2, ADR-092), leads the text.
      const lift = await liftOf(tx, ctx.requestId, s.elevatorId);
      const said = (lift ? `${lift}: ${text ?? "—"}` : text)?.slice(0, 2000) ?? null;
      switch (s.kind) {
        case "part": {
          const name = data.partName ?? proposal.part_name ?? text;
          if (!name) throw new Conflict("part_name_required");
          const { project } = await getProject(tx, ctx, { id: projectId });
          const { id } = await createRequest(tx, ctx, {
            origin: "project_stage",
            projectId,
            stage: project.currentStage as Stage,
            note: said,
            lines: [
              {
                name: name.slice(0, 200),
                quantity: data.quantity ?? quantityOf(proposal.quantity),
                unit: data.unit ?? proposal.unit?.trim().slice(0, MAX_UNIT) ?? "buc",
              },
            ],
          });
          appliedRef = `procurement.purchase_request:${id}`;
          break;
        }
        case "progress":
        case "other":
        case "media": {
          const taken = await takeReportMedia(tx, ctx, row.message, "projects");
          media = { moved: taken.moved.length, left: taken.left };
          const fileIds = taken.moved;
          await recordFieldReport(tx, ctx, {
            projectId,
            text: said ?? "—",
            at,
            reportRef: row.message.id,
            fileIds,
          });
          appliedRef = `projects.project_event:${projectId}`;
          break;
        }
        default:
          throw new Conflict("kind_not_for_target");
      }
    } else if (s.targetKind === "none" && s.kind === "part") {
      // A spare part for no lift (Max 2026-12-20: "just a part", e.g. for the stock): a
      // purchase request, as a project's part is.
      const name = data.partName ?? proposal.part_name ?? text;
      if (!name) throw new Conflict("part_name_required");
      const { id } = await createRequest(tx, ctx, {
        origin: "manual",
        note: text?.slice(0, 2000) ?? null,
        lines: [
          {
            name: name.slice(0, 200),
            quantity: data.quantity ?? quantityOf(proposal.quantity),
            unit: data.unit ?? proposal.unit?.trim().slice(0, MAX_UNIT) ?? "buc",
          },
        ],
      });
      appliedRef = `procurement.purchase_request:${id}`;
    }
    // Any other report with no lift or project is only acknowledged (nothing to apply).

    await updateSuggestion(tx, s.id, {
      status: "confirmed",
      decidedBy: deciderOf(ctx),
      decidedAt: now,
      appliedRef,
      version: s.version + 1,
    });
    await recordAudit(tx, ctx, {
      action: "telegram.suggestion.confirm",
      entityType: "telegram_suggestion",
      entityId: s.id,
      before: { status: "pending" },
      after: {
        status: "confirmed",
        appliedRef,
        ...(media && (media.moved > 0 || media.left > 0) ? { media } : {}),
        // What the reviewer changed from the suggestion (empty: taken as it was).
        corrected: Object.fromEntries(
          Object.entries({
            day: data.day,
            idleReason: data.idleReason,
            text: data.text,
            partName: data.partName,
            quantity: data.quantity,
            unit: data.unit,
          }).filter(([, v]) => v !== null && v !== undefined),
        ),
      },
    });
    await emit(tx, ctx, {
      type: SUGGESTION_DECIDED,
      aggregateType: "telegram_suggestion",
      aggregateId: s.id,
      payload: { suggestionId: s.id, messageId: s.messageId, status: "confirmed", appliedRef },
    });
    await tellSender(tx, ctx, row, "confirmed", null);
    return { outcome: "confirmed", appliedRef };
  });
}

/** "Resolved" on a query card (CRM revision 1, remark 7): every chip it still holds. */
export const resolveSuggestionsSchema = z.object({
  items: z
    .array(z.object({ id: z.uuid(), version: z.number().int().min(1) }))
    .min(1)
    .max(50)
    .refine((items) => new Set(items.map((i) => i.id)).size === items.length, {
      message: "duplicate",
    }),
});

/**
 * Confirms all the suggestions of one card, in the order given, in one
 * transaction (CRM revision 1, remark 7): each as its own confirm would,
 * with the values it suggested. One that can't be applied (a part with no
 * name, a return with no open stop) refuses the lot, so nothing half-applies.
 */
export async function resolveSuggestions(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof resolveSuggestionsSchema>,
  deps: ReviewDeps,
): Promise<{ confirmed: number }> {
  authorizeReviewer(ctx);
  const { items } = resolveSuggestionsSchema.parse(input);
  return db.transaction(async (tx) => {
    let confirmed = 0;
    for (const item of items) {
      const { outcome } = await confirmSuggestion(tx, ctx, item, deps);
      if (outcome === "confirmed") confirmed += 1;
    }
    return { confirmed };
  });
}

/** Most photos and videos one confirm carries into the lift's or project's history. */
const MAX_HISTORY_MEDIA = 50;

/**
 * Hands the report's stored photos and videos (its own and the rest of its
 * burst) over to the module whose history keeps them (M5 criterion 4). The
 * first confirmed history entry of a burst takes them; a later one finds
 * none left under telegram and takes nothing.
 */
async function takeReportMedia(
  tx: DbExecutor,
  ctx: ActorContext,
  message: { id: string; burstRootId: string | null; visitId: string | null },
  to: "servicing" | "projects",
): Promise<{ moved: string[]; left: number }> {
  // A visit's photos go with its first confirmed history entry (one query, Max 2026-12-14).
  const media = message.visitId
    ? await selectVisitMedia(tx, [message.visitId])
    : await selectBurstMedia(tx, [message.burstRootId ?? message.id]);
  const visual = media.filter(
    (m) => (m.kind === "photo" || m.kind === "video") && m.status !== "too_large",
  );
  const fileIds = visual
    .filter((m) => m.status === "stored")
    .map((m) => m.fileId)
    .filter((f): f is string => f !== null)
    .slice(0, MAX_HISTORY_MEDIA);
  if (fileIds.length === 0) return { moved: [], left: visual.length };
  const section = to === "servicing" ? "maintenance" : "installation";
  const moved = await transferFiles(
    tx,
    ctx,
    { fileIds, from: "telegram", to },
    PERMISSION[section],
  );
  // Still downloading or scanning, failed, infected, or already in a history.
  return { moved, left: visual.length - moved.length };
}

/** Rejects a suggestion with a reason; nothing is applied and the sender is told why. */
export async function rejectSuggestion(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof rejectSuggestionSchema>,
  deps: Pick<ReviewDeps, "now"> = {},
): Promise<void> {
  authorizeReviewer(ctx);
  const data = rejectSuggestionSchema.parse(input);
  const now = (deps.now ?? (() => new Date()))();
  await db.transaction(async (tx) => {
    const row = await lockSuggestion(tx, data.id);
    if (!row) throw new NotFound();
    authorize(ctx, PERMISSION[sectionOf(row.suggestion.targetKind, row.chat.context)]);
    const s = row.suggestion;
    if (s.status !== "pending") throw new Conflict("suggestion_decided");
    if (s.version !== data.version) throw new Conflict("stale_version");
    // A note or extra status written into the history at once leaves it (bot v2, ADR-091).
    const entryId = loggedEntryOf(s.appliedRef);
    if (entryId && s.elevatorId) {
      // Any maintenance reviewer may take it back (management has no log.write of its own):
      // servicing is called with log.write alone, on the reviewer's behalf, audited as them.
      const remover = systemActor("worker:telegram.reject", ["servicing.log.write"], {
        requestId: newId(now),
        ...(deciderOf(ctx) ? { onBehalfOf: deciderOf(ctx)! } : {}),
      });
      await removeServiceLogEntry(
        tx,
        remover,
        { entryId, elevatorId: s.elevatorId, reason: data.reason },
        { now: () => now },
      );
    }
    await updateSuggestion(tx, s.id, {
      status: "rejected",
      decidedBy: deciderOf(ctx),
      decidedAt: now,
      rejectReason: data.reason,
      version: s.version + 1,
    });
    await recordAudit(tx, ctx, {
      action: "telegram.suggestion.reject",
      entityType: "telegram_suggestion",
      entityId: s.id,
      before: { status: "pending" },
      after: { status: "rejected" },
      reason: data.reason,
    });
    await emit(tx, ctx, {
      type: SUGGESTION_DECIDED,
      aggregateType: "telegram_suggestion",
      aggregateId: s.id,
      payload: { suggestionId: s.id, messageId: s.messageId, status: "rejected", appliedRef: null },
    });
    await tellSender(tx, ctx, row, "rejected", data.reason);
  });
}

function deciderOf(ctx: ActorContext): string | null {
  return ctx.kind === "user" ? ctx.userId : (ctx.onBehalfOf ?? null);
}

type Locked = NonNullable<Awaited<ReturnType<typeof lockSuggestion>>>;

const KIND_KEY = {
  idle_start: "kindIdleStart",
  idle_end: "kindIdleEnd",
  part: "kindPart",
  visit: "kindVisit",
  progress: "kindProgress",
  media: "kindMedia",
  other: "kindOther",
} as const;

/** F7: one reply under the report in its chat, in the sender's language. */
async function tellSender(
  tx: DbExecutor,
  ctx: ActorContext,
  row: Locked,
  outcome: "confirmed" | "rejected",
  reason: string | null,
): Promise<void> {
  if (row.chat.status !== "approved") return;
  // A visit's card shows the decision instead of a new message (Max 2026-12-14).
  if (row.message.visitId) {
    await refreshCard(tx, row.message.visitId, row.chat);
    return;
  }
  const link = await selectLiveLinkByTg(tx, row.message.tgUserId);
  const t = botText(linkLocale(link));
  const key = KIND_KEY[row.suggestion.kind as keyof typeof KIND_KEY] ?? "kindOther";
  const what = t(key);
  const lift = await liftOf(tx, ctx.requestId, row.suggestion.elevatorId);
  const where = lift ? ` — ${lift}` : "";
  const summary = summaryOf(row.suggestion.proposal);
  const head =
    outcome === "confirmed"
      ? t("replyConfirmed", { what, where })
      : t("replyRejected", { what, where, reason: reason ?? "" });
  await queueMessage(tx, {
    cause: ["decided", row.suggestion.id],
    tgChatId: row.chat.tgChatId,
    replyTo: row.message.tgMessageId,
    text: summary ? `${head}\n${t("quoted", { text: summary })}` : head,
  });
}

/**
 * The time the model read from the report, only with an explicit offset and
 * between two weeks before the report and the report itself; else the
 * report's own time.
 */
function boundedAt(value: string | null | undefined, sentAt: Date): Date {
  if (!value || !/(Z|[+-]\d{2}:?\d{2})$/.test(value)) return sentAt;
  const at = new Date(value);
  const t = at.getTime();
  if (Number.isNaN(t) || t > sentAt.getTime() || t < sentAt.getTime() - MAX_BACKDATE_MS) {
    return sentAt;
  }
  return at;
}

/** A proposal's quantity as servicing and procurement take it (text, up to 3 decimals). */
function quantityOf(value: number | null | undefined): string {
  if (!value || !(value > 0) || value > 999_999_999) return "1";
  const rounded = Math.round(value * 1000) / 1000;
  return rounded > 0 ? rounded.toFixed(3).replace(/\.?0+$/, "") : "1";
}

/** The lift's code and address for the sender's reply (the sender chose that lift). */
export async function liftOf(
  tx: DbExecutor,
  requestId: string,
  elevatorId: string | null,
): Promise<string | null> {
  if (!elevatorId) return null;
  const reader = systemActor("worker:telegram.reply", ["register.read"], { requestId });
  const [found] = await matchElevators(tx, reader, { q: "", preferIds: [elevatorId], limit: 1 });
  return found ? [found.internalCode, found.label].filter(Boolean).join(" · ") : null;
}

/** The report's one-line summary, shortened, quoted back to the sender. */
function summaryOf(proposal: unknown): string | null {
  const summary =
    proposal && typeof proposal === "object" && "summary" in proposal
      ? (proposal as { summary: unknown }).summary
      : null;
  if (typeof summary !== "string") return null;
  const flat = summary.replace(/\s+/g, " ").trim();
  if (!flat || flat === "-") return null;
  return flat.length > 120 ? `${flat.slice(0, 119)}…` : flat;
}
