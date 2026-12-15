import type { z } from "zod";

import {
  listClientTemplates,
  listMessagesAbout,
  queueClientMessage,
  recordNoticePostponed,
} from "@/modules/notifications";
import { getClientReach } from "@/modules/register";
import { createTask } from "@/modules/tasks";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { addDays, todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { NotFound } from "@/platform/problem";

import { selectProject } from "../db/projects";
import { postponeStageNoticeSchema, sendStageNoticeSchema } from "../schemas";

/**
 * Stage notices (CRM revision 2 PR H2, ADR-086). When a project enters a
 * stage that has a stage notice template (one naming that stage, or one for
 * any stage), the project page asks whoever may message clients: "Tell the
 * client the project is now in <stage>?" Now sends it; Not now gives them a
 * task. Each answer is kept per project and stage, so the question comes
 * back only for the next stage.
 */
const READ = "projects.read" as const;
const SEND = "notifications.client.send" as const;
const RELATED = "projects.project";

type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export interface StageNotice {
  stage: string;
  state: "ask" | "sent" | "postponed";
  at: Date | null;
}

/** The current stage's notice, or null when no template fits or the reader may not send. */
export async function getStageNotice(
  db: DbExecutor,
  ctx: ActorContext,
  input: { projectId: string },
): Promise<StageNotice | null> {
  authorize(ctx, READ);
  if (!can(ctx, SEND)) return null;
  const { projectId } = postponeStageNoticeSchema.pick({ projectId: true }).parse(input);
  const project = await selectProject(db, projectId);
  if (!project) throw new NotFound();
  if (project.status !== "active") return null;
  const stage = project.currentStage;
  const templates = await listClientTemplates(db, ctx, {
    purpose: "stage_notice",
    activeOnly: true,
  });
  if (!templates.some((t) => t.stage === null || t.stage === stage)) return null;
  const last = (
    await listMessagesAbout(db, ctx, { relatedType: RELATED, relatedIds: [project.id] })
  ).find((m) => m.relatedKey === stage);
  return { stage, state: last ? last.status : "ask", at: last?.createdAt ?? null };
}

export async function sendStageNotice(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof sendStageNoticeSchema>,
  deps: Deps = {},
): Promise<{ id: string; deliveries: number }> {
  authorize(ctx, READ);
  authorize(ctx, SEND);
  const data = sendStageNoticeSchema.parse(input);
  const project = await selectProject(db, data.projectId);
  if (!project) throw new NotFound();
  const [to] = await getClientReach(db, ctx, { clientIds: [project.clientId] });
  if (!to) throw new NotFound();
  return db.transaction((tx) =>
    queueClientMessage(
      tx,
      ctx,
      {
        purpose: "stage_notice",
        templateId: data.templateId,
        channel: data.channel,
        to,
        values: {
          client: to.name,
          project: `${project.number} ${project.title}`,
          stage: data.stageLabel,
        },
        related: { type: RELATED, id: project.id, key: project.currentStage },
      },
      deps,
    ),
  );
}

/** "Not now": a task for the person to tell the client tomorrow. */
export async function postponeStageNotice(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof postponeStageNoticeSchema>,
  deps: Deps = {},
): Promise<{ taskId: string }> {
  authorize(ctx, READ);
  authorize(ctx, SEND);
  const me = actingUser(ctx, SEND);
  const data = postponeStageNoticeSchema.parse(input);
  const project = await selectProject(db, data.projectId);
  if (!project) throw new NotFound();
  const today = todayInChisinau(clock(deps));
  return db.transaction(async (tx) => {
    const { id: taskId } = await createTask(
      tx,
      ctx,
      {
        title: `Stage notice: ${project.number}, ${data.stageLabel}`.slice(0, 200),
        description: `/projects/${project.id}`,
        assigneeId: me,
        dueOn: addDays(today, 1),
      },
      deps,
    );
    await recordNoticePostponed(
      tx,
      ctx,
      {
        clientId: project.clientId,
        purpose: "stage_notice",
        related: { type: RELATED, id: project.id, key: project.currentStage },
        taskId,
      },
      deps,
    );
    return { taskId };
  });
}
