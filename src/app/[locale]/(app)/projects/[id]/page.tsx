import { getTranslations } from "next-intl/server";

import { listStaff } from "@/modules/identity";
import { listBuyers, listRequests, type RequestStatus } from "@/modules/procurement";
import { describeSalesContracts } from "@/modules/sales";
import { RequestMaterialsButton } from "@/modules/procurement/ui/request-drawer";
import { RequestsCard } from "@/modules/procurement/ui/requests-card";
import { itemsSummary } from "@/modules/procurement/ui/view";
import { prepaymentPolicy } from "@/composition";
import {
  canWorkOn,
  getBoard,
  getConfiguration,
  getProject,
  getProjectPrepayment,
  getStageNotice,
  getTask,
  listProjectFiles,
  listProjectHistory,
  type PermitAuthority,
  type PermitStatus,
  PREPAYMENT_OVERRIDE,
  type ProjectEvent,
  type Stage,
  type StepKind,
  type StepStatus,
} from "@/modules/projects";
import { MailOrigin } from "@/modules/mail/ui/mail-origin";
import { ConfigurationCard } from "@/modules/projects/ui/configuration-card";
import { PermitsBoard } from "@/modules/projects/ui/permits-board";
import { type ProjectTab, ProjectScreen } from "@/modules/projects/ui/project-screen";
import type { TaskDetailView } from "@/modules/projects/ui/task-drawer";
import { NoticePrompt } from "@/modules/notifications/ui/client-message-parts";
import { linkedTaskViews } from "@/modules/tasks/ui/linked-tasks";
import { LinkedTasksCard } from "@/modules/tasks/ui/linked-tasks-card";
import { listLaunchBlockers } from "@/modules/telegram";
import { LaunchBlockersCard } from "@/modules/telegram/ui/launch-blockers-card";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { DomainError } from "@/platform/problem";
import { sortByLabel } from "@/ui";

import { sendTemplates } from "../../_lib/client-messages";
import { solveBlockerAction } from "../../admin/telegram/actions";
import { mailOrigins } from "../../mail/_lib";
import { createRequestAction } from "../../procurement/actions";
import { orNotFound } from "../../register/_lib";
import {
  addPermitAction,
  advanceStageAction,
  attachPermitFilesAction,
  cancelPermitAction,
  movePermitAction,
  postponeStageNoticeAction,
  sendStageNoticeAction,
  setStepAction,
  updatePermitAction,
  assignTaskAction,
  attachProjectFilesAction,
  commentTaskAction,
  createTaskAction,
  hideTaskCommentAction,
  moveTaskAction,
  setProjectStatusAction,
  setTaskStatusAction,
  stepBackStageAction,
  updateProjectAction,
  updateTaskAction,
} from "../actions";
import { departmentLabeller, projectsReader, projectStaff, siteLabels } from "../_lib";

export const dynamic = "force-dynamic";

const TABS = new Set<ProjectTab>(["board", "permits", "history", "details"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (d: Date | null) => d?.toISOString() ?? null;

/** One project: board, history and details; `?task=` opens a task (projects.read). */
export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ tab?: string; task?: string }>;
}) {
  const { locale, id } = await params;
  const query = await searchParams;
  const actor = await projectsReader(locale);
  const db = getDb();
  const { project, stages } = await orNotFound(getProject(db, actor, { id }));
  const tab: ProjectTab = TABS.has(query.tab as ProjectTab) ? (query.tab as ProjectTab) : "board";
  // History and files load only for the tab that shows them.
  const [board, events, files, staff, configuration, prepayment] = await Promise.all([
    getBoard(db, actor, { id }),
    tab === "history" ? listProjectHistory(db, actor, { id, limit: 200 }) : [],
    tab === "details" || tab === "permits" ? listProjectFiles(db, actor, { id }) : [],
    projectStaff(actor),
    getConfiguration(db, actor, { id }),
    getProjectPrepayment(db, actor, { id }, { prepayment: prepaymentPolicy }),
  ]);
  const open = project.status === "active" || project.status === "on_hold";
  const canManage = can(actor, "projects.manage");
  const canWrite = can(actor, "projects.task.write");
  // Assignees must be able to work on tasks; departments are the roles they hold.
  const workers = canWrite ? await listStaff(db, actor, { permission: "projects.task.work" }) : [];
  const department = await departmentLabeller(locale);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const nameOf = (userId: string | null) => (userId ? (names.get(userId) ?? "—") : null);
  const titles = new Map(board.map((task) => [task.id, task.title]));
  const site = (await siteLabels(actor, [project.buildingId])).get(project.buildingId) ?? "—";
  const summary = await summarizer(locale, titles);
  const materials = await materialsFor(actor, locale, project, stages);
  // Installers' problems that block the launch (CRM revision 2 T3, ADR-090).
  const canSolveBlockers = can(actor, "telegram.review.installation");
  const blockers = canSolveBlockers
    ? await listLaunchBlockers(db, actor, { projectId: project.id })
    : [];
  // General tasks about this project (an @mention in the installation group, ADR-076).
  const generalTasks = can(actor, "tasks.work")
    ? await linkedTaskViews(db, actor, { projectId: project.id })
    : null;
  const [salesLink] =
    project.salesContractId && can(actor, "sales.read")
      ? await describeSalesContracts(db, actor, [project.salesContractId])
      : [];

  // A stale or foreign `?task=` simply opens nothing.
  let openTask: TaskDetailView | null = null;
  if (query.task && UUID.test(query.task)) {
    try {
      openTask = await taskView(actor, query.task, nameOf, department);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
    }
    if (openTask && openTask.projectId !== project.id) openTask = null;
  }

  const notice = await stageNotice(actor, locale, project.id);
  return (
    <ProjectScreen
      notice={notice}
      project={{
        id: project.id,
        number: project.number,
        title: project.title,
        site,
        stage: project.currentStage as Stage,
        status: project.status as never,
        statusReason: project.statusReason,
        managerId: project.managerId,
        manager: nameOf(project.managerId),
        plannedStart: project.plannedStart,
        plannedEnd: project.plannedEnd,
        description: project.description,
        salesOffer: project.salesContractId
          ? {
              number: salesLink?.offerNumber ?? null,
              opportunityId: salesLink?.opportunityId ?? null,
              contractId: project.salesContractId,
              canOpenContract: can(actor, "sales.contract.read"),
            }
          : null,
        version: project.version,
        stages: stages.map((s) => ({
          kind: s.kind as Stage,
          startedAt: iso(s.startedAt),
          completedAt: iso(s.completedAt),
          openRequests: materials.openByStage.get(s.id) ?? 0,
        })),
      }}
      tab={tab}
      tasks={board.map((task) => ({
        id: task.id,
        stage: task.stage as Stage,
        title: task.title,
        status: task.status as never,
        owner:
          nameOf(task.assigneeId) ?? (task.departmentRole ? department(task.departmentRole) : null),
        dueOn: task.dueOn,
        canMove: canWorkOn(actor, task),
      }))}
      history={events.map((e) => ({
        id: e.id,
        at: e.at.toISOString(),
        actor: nameOf(e.actorId) ?? e.actorLabel,
        summary: summary(e),
      }))}
      files={files.map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        task: f.taskId ? (titles.get(f.taskId) ?? null) : null,
      }))}
      openTask={openTask}
      staff={sortByLabel(staff.map((s) => ({ value: s.id, label: s.name })))}
      assignees={sortByLabel(workers.map((s) => ({ value: s.id, label: s.name })))}
      departments={sortByLabel(
        [...new Set(workers.map((s) => s.roleCode))].map((code) => ({
          value: code,
          label: department(code),
        })),
      )}
      can={{
        manage: canManage,
        write: canWrite,
        work: can(actor, "projects.task.work"),
      }}
      configuration={
        <>
          <LaunchBlockersCard
            blockers={blockers.map((b) => ({ ...b, reportedAt: b.reportedAt.toISOString() }))}
            {...(canSolveBlockers ? { solve: solveBlockerAction } : {})}
          />
          <ConfigurationCard
            projectId={project.id}
            steps={configuration.steps.map((s) => ({
              kind: s.kind as StepKind,
              status: s.status as StepStatus,
              version: s.version,
              updatedBy: nameOf(s.updatedBy),
              updatedAt: iso(s.updatedAt),
            }))}
            prepayment={project.salesContractId ? prepayment : undefined}
            canManage={canManage}
            showAmounts={can(actor, "billing.read") || can(actor, "sales.contract.read")}
            open={open}
            setStep={setStepAction}
          />
        </>
      }
      permits={{
        open: configuration.permits.filter(
          (p) => p.status !== "approved" && p.status !== "cancelled",
        ).length,
        node: (
          <PermitsBoard
            projectId={project.id}
            permits={configuration.permits.map((p) => ({
              id: p.id,
              authority: p.authority as PermitAuthority,
              authorityName: p.authorityName,
              status: p.status as PermitStatus,
              version: p.version,
              responsibleId: p.responsibleId,
              responsible: nameOf(p.responsibleId),
              submittedOn: p.submittedOn,
              documentNumber: p.documentNumber,
              receivedOn: p.receivedOn,
              notes: p.notes,
              cancelReason: p.cancelReason,
              files: files
                .filter((f) => f.permitId === p.id)
                .map((f) => ({
                  id: f.id,
                  name: f.name,
                  mimeType: f.mimeType,
                  sizeBytes: f.sizeBytes,
                })),
            }))}
            staff={sortByLabel(staff.map((s) => ({ value: s.id, label: s.name })))}
            canManage={canManage}
            open={open}
            actions={{
              addPermit: addPermitAction,
              updatePermit: updatePermitAction,
              movePermit: movePermitAction,
              cancelPermit: cancelPermitAction,
              attachPermitFiles: attachPermitFilesAction,
            }}
          />
        ),
      }}
      prepaymentUnpaid={
        prepayment && prepayment.paidBani < prepayment.requiredBani
          ? { mayOverride: can(actor, PREPAYMENT_OVERRIDE) }
          : null
      }
      materials={
        <>
          {materials.node}
          {generalTasks ? <LinkedTasksCard tasks={generalTasks} /> : null}
        </>
      }
      actions={{
        updateProject: updateProjectAction,
        advance: advanceStageAction,
        stepBack: stepBackStageAction,
        setProjectStatus: setProjectStatusAction,
        createTask: createTaskAction,
        move: moveTaskAction,
        update: updateTaskAction,
        assign: assignTaskAction,
        setStatus: setTaskStatusAction,
        comment: commentTaskAction,
        hideComment: hideTaskCommentAction,
        attach: attachProjectFilesAction,
      }}
    />
  );
}

async function taskView(
  actor: ActorContext,
  id: string,
  nameOf: (userId: string | null) => string | null,
  department: (code: string) => string,
): Promise<TaskDetailView> {
  const detail = await getTask(getDb(), actor, { id });
  const thread = (await mailOrigins(getDb(), actor, "project_task", [id])).get(id);
  const { task } = detail;
  const me = actor.kind === "user" ? actor.userId : null;
  return {
    id: task.id,
    projectId: task.projectId,
    version: task.version,
    stage: task.stage as Stage,
    title: task.title,
    description: task.description,
    status: task.status as never,
    assigneeId: task.assigneeId,
    assignee: nameOf(task.assigneeId),
    departmentRole: task.departmentRole,
    department: task.departmentRole ? department(task.departmentRole) : null,
    dueOn: task.dueOn,
    mailOrigin: thread ? <MailOrigin thread={thread} /> : null,
    doneBy: nameOf(task.doneBy),
    doneAt: iso(task.doneAt),
    comments: detail.comments.map((c) => ({
      id: c.id,
      author: nameOf(c.authorId) ?? "—",
      mine: c.authorId === me,
      body: c.body,
      createdAt: c.createdAt.toISOString(),
    })),
    files: detail.files,
    canWork: detail.canWork,
  };
}

/** One line of history in the page's language. */
async function summarizer(locale: string, titles: Map<string, string>) {
  const t = await getTranslations({ locale, namespace: "projects" });
  const label = (
    group:
      | "stages"
      | "statuses"
      | "taskStatuses"
      | "configuration.steps"
      | "configuration.statuses"
      | "permits.statuses"
      | "permits.authorities",
    value: unknown,
  ) => {
    const key = `${group}.${String(value)}`;
    return typeof value === "string" && t.has(key) ? t(key as "stages.ordering") : "";
  };
  // CTSiC and INST are translated; another authority keeps the name it was given.
  const authority = (d: Record<string, unknown>) =>
    label("permits.authorities", d.authority) || String(d.authority ?? "");
  return (e: ProjectEvent): string => {
    const d = (e.data ?? {}) as Record<string, unknown>;
    const task = (e.taskId ? titles.get(e.taskId) : undefined) ?? String(d.title ?? "");
    switch (e.type) {
      case "project.created":
        return t("events.projectCreated", { number: String(d.number ?? "") });
      case "project.updated":
        return t("events.projectUpdated");
      case "stage.advanced":
        return t("events.stageAdvanced", {
          from: label("stages", d.from),
          to: label("stages", d.to),
        });
      case "project.completed":
        return t("events.projectCompleted");
      case "stage.reopened":
        return t("events.stageReopened", {
          to: label("stages", d.to),
          reason: String(d.reason ?? ""),
        });
      case "project.status_changed":
        return d.reason
          ? t("events.statusChangedReason", {
              to: label("statuses", d.to),
              reason: String(d.reason),
            })
          : t("events.statusChanged", { to: label("statuses", d.to) });
      case "task.created":
        return t("events.taskCreated", { task });
      case "task.updated":
        return t("events.taskUpdated", { task });
      case "task.assigned":
        return t("events.taskAssigned", { task });
      case "task.moved":
        return t("events.taskMoved", { task, to: label("stages", d.to) });
      case "task.status_changed":
        return t("events.taskStatus", { task, to: label("taskStatuses", d.to) });
      case "comment.added":
        return t("events.commentAdded", { task });
      case "comment.hidden":
        return t("events.commentHidden", { task });
      case "files.attached":
        return task
          ? t("events.filesAttachedTask", { count: Number(d.count ?? 0), task })
          : t("events.filesAttached", { count: Number(d.count ?? 0) });
      case "contract.registered":
        return t("events.contractRegistered", { number: String(d.number ?? "") });
      case "procurement.requested":
        return t("events.procurementRequested", { number: String(d.number ?? "") });
      case "step.changed":
        return t("events.stepChanged", {
          step: label("configuration.steps", d.kind),
          to: label("configuration.statuses", d.to),
        });
      case "permit.added":
        return t("events.permitAdded", { permit: authority(d) });
      case "permit.updated":
        return t("events.permitUpdated", { permit: authority(d) });
      case "permit.moved":
        return t("events.permitMoved", {
          permit: authority(d),
          to: label("permits.statuses", d.to),
        });
      case "permit.cancelled":
        return t("events.permitCancelled", {
          permit: authority(d),
          reason: String(d.reason ?? ""),
        });
      case "permit.files":
        return t("events.permitFiles", { permit: authority(d), count: Number(d.count ?? 0) });
      case "prepayment.overridden":
        return t("events.prepaymentOverridden", { reason: String(d.reason ?? "") });
      case "telegram.report":
        return t("events.fieldReport", { text: String(d.text ?? "") });
      case "procurement.received":
        return d.complete
          ? t("events.procurementReceived", { number: String(d.number ?? "") })
          : t("events.procurementPartial", { number: String(d.number ?? "") });
      default:
        return e.type;
    }
  };
}

const WAITING: ReadonlySet<string> = new Set(["new", "ordered", "partially_received"]);

/**
 * The project's purchase requests (procurement.read) and "Request Materials"
 * (procurement.request.create, open projects only), with open counts per stage.
 */
async function materialsFor(
  actor: ActorContext,
  locale: string,
  project: { id: string; status: string; currentStage: string },
  stages: readonly { id: string; kind: string }[],
) {
  const requests = can(actor, "procurement.read")
    ? await listRequests(getDb(), actor, { projectId: project.id, limit: 200 })
    : null;
  const openByStage = new Map<string, number>();
  for (const { request } of requests ?? []) {
    if (request.originId && WAITING.has(request.status)) {
      openByStage.set(request.originId, (openByStage.get(request.originId) ?? 0) + 1);
    }
  }
  const canRequest =
    can(actor, "procurement.request.create") &&
    (project.status === "active" || project.status === "on_hold");
  const [t, buyers] = await Promise.all([
    getTranslations({ locale, namespace: "projects.stages" }),
    canRequest ? listBuyers(getDb(), actor) : [],
  ]);
  const button = canRequest ? (
    <RequestMaterialsButton
      action={createRequestAction}
      buyers={buyers.map((b) => ({ value: b.id, label: b.name }))}
      project={{
        id: project.id,
        stage: project.currentStage,
        stages: stages.map((s) => ({ value: s.kind, label: t(s.kind as Stage) })),
      }}
    />
  ) : null;
  const node = requests ? (
    <RequestsCard
      linked
      actions={button}
      requests={requests.map(({ request: r, firstItem, lineCount }) => ({
        id: r.id,
        number: r.number,
        status: r.status as RequestStatus,
        summary: itemsSummary(firstItem, lineCount),
      }))}
    />
  ) : button ? (
    <div>{button}</div>
  ) : null;
  return { node, openByStage };
}

/** "Send the client a notice about this stage now?" (ADR-086); null when nothing to ask. */
async function stageNotice(actor: ActorContext, locale: string, projectId: string) {
  const notice = await getStageNotice(getDb(), actor, { projectId });
  if (!notice) return null;
  const [templates, t, ts] = await Promise.all([
    sendTemplates(actor, "stage_notice", notice.stage),
    getTranslations({ locale, namespace: "notifications.clientSend" }),
    getTranslations({ locale, namespace: "projects.stages" }),
  ]);
  const stageLabel = ts(notice.stage as Stage);
  return (
    <NoticePrompt
      title={t("stageNoticeTitle", { stage: stageLabel })}
      description={t("stageNoticeHint")}
      state={notice.state}
      at={notice.at}
      templates={templates}
      hidden={{ projectId, stageLabel }}
      send={sendStageNoticeAction}
      postpone={postponeStageNoticeAction}
    />
  );
}
