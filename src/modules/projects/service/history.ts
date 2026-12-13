import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { describeFiles } from "@/modules/documents";
import { type ActorContext, actingUser, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import type { JsonObject } from "@/platform/json";
import { markProcessed } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import { insertProjectEvent, selectProject } from "../db/projects";
import { insertProjectFiles, selectLinkedProjectFiles } from "../db/tasks";

/**
 * Writes one row of project history (ADR-058) in the caller's transaction,
 * next to its audit row. `data` holds ids and short display values only.
 */
export async function recordProjectEvent(
  tx: DbExecutor,
  ctx: ActorContext,
  event: { projectId: string; taskId?: string | null; type: string; data?: JsonObject; at: Date },
): Promise<void> {
  const actorId = ctx.kind === "user" ? ctx.userId : (ctx.onBehalfOf ?? null);
  await insertProjectEvent(tx, {
    projectId: event.projectId,
    taskId: event.taskId ?? null,
    type: event.type,
    data: event.data ?? {},
    actorId,
    actorLabel: ctx.kind === "user" ? `user:${ctx.userId}` : ctx.name,
    at: event.at,
  });
}

export const fieldReportSchema = z.object({
  projectId: z.uuid(),
  text: z.string().trim().min(1).max(2000),
  at: z.date(),
  /** The Telegram report it came from (M5 phase 8). */
  reportRef: z.uuid(),
  /** The report's photos, already handed to projects (documents `transferFiles`). */
  fileIds: z.array(z.uuid()).max(50).default([]),
});

/**
 * A field report the office confirmed (Installation Queries, M5 phase 8):
 * one `telegram.report` row in the project's history, with its text cut to
 * 500 characters. Only on an active or paused project.
 */
export async function recordFieldReport(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof fieldReportSchema>,
): Promise<void> {
  authorize(ctx, "projects.task.work");
  const data = fieldReportSchema.parse(input);
  await db.transaction(async (tx) => {
    const project = await selectProject(tx, data.projectId);
    if (!project) throw new NotFound();
    if (project.status !== "active" && project.status !== "on_hold") {
      throw new Conflict("project_not_active");
    }
    const fileIds = [...new Set(data.fileIds)];
    if (fileIds.length > 0) {
      const owned = await describeFiles(
        tx,
        ctx,
        { fileIds },
        { ownerModule: "projects", permission: "projects.task.work" },
      );
      if (owned.length !== fileIds.length) throw new NotFound();
      if ((await selectLinkedProjectFiles(tx, fileIds)).length > 0) {
        throw new Conflict("file_already_linked");
      }
      const createdBy = actingUser(ctx, "projects.task.work");
      await insertProjectFiles(
        tx,
        fileIds.map((fileId) => ({
          fileId,
          projectId: project.id,
          taskId: null,
          createdBy,
          createdAt: data.at,
        })),
      );
    }
    await recordProjectEvent(tx, ctx, {
      projectId: project.id,
      type: "telegram.report",
      data: { text: data.text.slice(0, 500), reportRef: data.reportRef, files: fileIds.length },
      at: data.at,
    });
    await recordAudit(tx, ctx, {
      action: "projects.field_report",
      entityType: "project",
      entityId: project.id,
      after: { reportRef: data.reportRef, ...(fileIds.length > 0 ? { fileIds } : {}) },
    });
  });
}

export const PROCUREMENT_HISTORY_SUBSCRIBER = "projects.procurement-history";

const procurementPayload = z.object({
  requestId: z.uuid(),
  number: z.string().regex(/^CA-[0-9]{4,}$/),
  projectId: z.uuid().nullish(),
  complete: z.boolean().optional(),
});

/**
 * Worker side (`projects.procurement-history`, M4 phase 6): a purchase
 * request for a project, or goods arriving for it, appear in the project's
 * history once per event. `ctx` acts on behalf of whoever did it.
 */
export async function recordProcurementHistory(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; eventType: string; payload: unknown; at: Date },
): Promise<"recorded" | "duplicate" | "no_project"> {
  authorize(ctx, "projects.read");
  const data = procurementPayload.parse(job.payload);
  if (!data.projectId) return "no_project";
  const projectId = data.projectId;
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, PROCUREMENT_HISTORY_SUBSCRIBER, job.eventId))) return "duplicate";
    if (!(await selectProject(tx, projectId))) return "no_project";
    const received = job.eventType === "procurement.goods.received.v1";
    await recordProjectEvent(tx, ctx, {
      projectId,
      type: received ? "procurement.received" : "procurement.requested",
      data: received
        ? { requestId: data.requestId, number: data.number, complete: data.complete ?? false }
        : { requestId: data.requestId, number: data.number },
      at: job.at,
    });
    return "recorded";
  });
}
