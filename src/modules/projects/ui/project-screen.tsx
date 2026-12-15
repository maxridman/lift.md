"use client";

import { ChevronDown, ChevronRight, Paperclip, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FileList,
  KanbanBoard,
  type KanbanMove,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  type StatusOf,
  Tabs,
  Timeline,
  useActionRunner,
} from "@/ui";

import { STAGES, type Stage } from "../engine/stages";
import { attachProjectFilesSchema, createTaskSchema, updateProjectSchema } from "../schemas";
import { type TaskActions, TaskDrawer, type TaskDetailView } from "./task-drawer";

/*
 * One project (M4 phase 4): its stage and status with the manager's
 * actions, the task board, the history and the details with files. Buttons
 * follow the reader's permissions; every action checks again on the server.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export type ProjectTab = "board" | "permits" | "history" | "details";

export interface ProjectView {
  id: string;
  number: string;
  title: string;
  site: string;
  stage: Stage;
  status: StatusOf<"project">;
  statusReason: string | null;
  managerId: string | null;
  manager: string | null;
  plannedStart: string | null;
  plannedEnd: string | null;
  description: string | null;
  /** The sales offer behind the project (M6 phase 6), when the reader may open sales. */
  /** The sales contract it came from: its offer (with sales.read), and the contract page when allowed. */
  salesOffer?: {
    number: string | null;
    opportunityId: string | null;
    contractId: string;
    canOpenContract: boolean;
  } | null;
  version: number;
  stages: {
    kind: Stage;
    startedAt: string | null;
    completedAt: string | null;
    /** Purchase requests of the stage still waiting for goods (procurement.read only). */
    openRequests?: number;
  }[];
}

export interface TaskCardView {
  id: string;
  stage: Stage;
  title: string;
  status: StatusOf<"task">;
  owner: string | null;
  dueOn: string | null;
  canMove: boolean;
}

export interface HistoryView {
  id: number;
  at: string;
  actor: string;
  /** Already translated. */
  summary: string;
}

export interface ProjectActions extends TaskActions {
  updateProject: Action;
  advance: Action;
  stepBack: Action;
  setProjectStatus: Action;
  createTask: Action;
  move: Action;
}

const taskId = (task: TaskCardView) => task.id;
const taskStage = (task: TaskCardView) => task.stage;
const taskLabel = (task: TaskCardView) => task.title;
const taskMovable = (task: TaskCardView) => task.canMove;
const noMove = () => false;

export function ProjectScreen({
  project,
  tab,
  tasks,
  history,
  files,
  openTask,
  staff,
  assignees,
  departments,
  can,
  actions,
  materials,
  configuration,
  permits,
  prepaymentUnpaid,
  notice,
}: {
  project: ProjectView;
  tab: ProjectTab;
  tasks: TaskCardView[];
  history: HistoryView[];
  files: { id: string; name: string; mimeType: string; sizeBytes: number; task: string | null }[];
  openTask: TaskDetailView | null;
  staff: { value: string; label: string }[];
  assignees: { value: string; label: string }[];
  departments: { value: string; label: string }[];
  can: { manage: boolean; write: boolean; work: boolean };
  actions: ProjectActions;
  /** The project's purchase requests and "Request Materials" (from procurement). */
  materials?: ReactNode;
  /** Configuration steps and the prepayment (ADR-080), above the tabs. */
  configuration?: ReactNode;
  /** The Permits board (ADR-080) and the number of permits still open. */
  permits?: { node: ReactNode; open: number };
  /**
   * Leaving Configuration while the prepayment is unpaid (ADR-080): the
   * accountant may continue with a reason; others see why it is refused.
   */
  prepaymentUnpaid?: { mayOverride: boolean } | null;
  /** Slot: "Send the client a stage notice now?" (ADR-086). */
  notice?: ReactNode;
}) {
  const t = useTranslations("projects");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const run = useActionRunner();
  const [dialog, setDialog] = useState<
    null | "edit" | "advance" | "back" | "hold" | "resume" | "cancel" | "task" | "files"
  >(null);
  const stageLabel = useCallback((s: Stage) => t(`stages.${s}`), [t]);
  const open = project.status === "active" || project.status === "on_hold";
  const stageIndex = STAGES.indexOf(project.stage);
  const last = stageIndex === STAGES.length - 1;
  // Only Configuration > Ordering waits for the prepayment.
  const gated = project.stage === "configuration" ? (prepaymentUnpaid ?? null) : null;

  const go = (next: { tab?: ProjectTab; task?: string | null }) => {
    const params = new URLSearchParams();
    const nextTab = next.tab ?? tab;
    if (nextTab !== "board") params.set("tab", nextTab);
    if (next.task) params.set("task", next.task);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const onMove = async ({ id, columnId, index }: KanbanMove) =>
    run(() => actions.move({ id, stage: columnId, position: index }), t("task.moved"));

  const confirm = async (work: () => Promise<ActionResult<unknown>>, done: string) => {
    try {
      await run(work, done);
      setDialog(null);
    } catch {
      // The problem is already shown; the dialog stays open with what was typed.
    }
  };

  const columns = STAGES.map((s) => ({ id: s, title: stageLabel(s) }));

  return (
    <>
      <PageHeader
        title={`${project.number} · ${project.title}`}
        status={<StatusBadge domain="project" status={project.status} />}
        meta={
          <span>
            {project.site} · {t("stageNow", { stage: stageLabel(project.stage) })}
          </span>
        }
        breadcrumbs={[
          { label: tn("groupProjects") },
          { label: t("title"), href: "/projects" },
          { label: project.number },
        ]}
        actions={
          can.manage && open ? (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="secondary" iconRight={<ChevronDown />}>
                      {t("more")}
                    </Button>
                  }
                />
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => setDialog("edit")}>{t("edit")}</DropdownMenuItem>
                  {stageIndex > 0 ? (
                    <DropdownMenuItem onClick={() => setDialog("back")}>
                      {t("stepBack")}
                    </DropdownMenuItem>
                  ) : null}
                  {project.status === "active" ? (
                    <DropdownMenuItem onClick={() => setDialog("hold")}>
                      {t("hold")}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => setDialog("resume")}>
                      {t("resume")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem tone="danger" onClick={() => setDialog("cancel")}>
                    {t("cancelProject")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {project.status === "active" ? (
                <Button iconRight={<ChevronRight />} onClick={() => setDialog("advance")}>
                  {last ? t("complete") : t("completeStage", { stage: stageLabel(project.stage) })}
                </Button>
              ) : null}
            </>
          ) : null
        }
      />
      {project.status === "on_hold" && project.statusReason ? (
        <p className="mb-4 text-secondary text-text-muted">
          {t("onHoldBecause", { reason: project.statusReason })}
        </p>
      ) : null}
      <ol className="mb-6 flex flex-wrap gap-2" aria-label={t("stagesLabel")}>
        {project.stages.map((s, i) => {
          const current = s.kind === project.stage && open;
          return (
            <li
              key={s.kind}
              aria-current={current ? "step" : undefined}
              className={
                current
                  ? "rounded-md border border-primary bg-surface-raised px-3 py-2 text-label text-text"
                  : "rounded-md border border-border bg-surface-muted px-3 py-2 text-label text-text-muted"
              }
            >
              {i + 1}. {stageLabel(s.kind)}
              {s.completedAt ? (
                <span className="ml-2 text-secondary">
                  {t("stageDone")} <DateText value={s.completedAt} />
                </span>
              ) : null}
              {s.openRequests ? (
                <Badge tone="warning" size="sm" className="ml-2">
                  {t("openRequests", { count: s.openRequests })}
                </Badge>
              ) : null}
            </li>
          );
        })}
      </ol>
      {notice}
      {configuration}
      <Tabs<ProjectTab>
        value={tab}
        onValueChange={(v) => go({ tab: v, task: null })}
        items={[
          {
            value: "board",
            label: t("tabBoard"),
            count: tasks.filter((x) => x.status === "open").length,
            content: (
              <div className="flex flex-col gap-3">
                {can.write && open ? (
                  <div>
                    <Button iconLeft={<Plus />} onClick={() => setDialog("task")}>
                      {t("task.new")}
                    </Button>
                  </div>
                ) : null}
                <KanbanBoard
                  aria-label={t("tasksBoard")}
                  columns={columns}
                  items={tasks}
                  getId={taskId}
                  getColumn={taskStage}
                  getLabel={taskLabel}
                  canMove={open ? taskMovable : noMove}
                  onMove={onMove}
                  renderCard={(task) => (
                    <div className="flex flex-col gap-1 py-1">
                      <Link
                        href={`/projects/${project.id}?task=${task.id}`}
                        replace
                        scroll={false}
                        className="text-body font-medium text-primary hover:underline"
                      >
                        {task.title}
                      </Link>
                      <span className="text-secondary text-text-muted">
                        {task.owner ?? t("task.unassigned")}
                        {task.dueOn ? (
                          <>
                            {" · "}
                            <DateText value={task.dueOn} />
                          </>
                        ) : null}
                      </span>
                      {task.status !== "open" ? (
                        <StatusBadge domain="task" status={task.status} />
                      ) : null}
                    </div>
                  )}
                />
                {materials}
              </div>
            ),
          },
          {
            value: "history",
            label: t("tabHistory"),
            content: (
              <Card>
                {history.length === 0 ? (
                  <p className="text-secondary text-text-muted">{t("noHistory")}</p>
                ) : (
                  <Timeline
                    items={history.map((h) => ({
                      id: String(h.id),
                      at: <DateText value={h.at} format="datetime" />,
                      actor: h.actor,
                      summary: h.summary,
                    }))}
                  />
                )}
              </Card>
            ),
          },
          ...(permits
            ? [
                {
                  value: "permits" as const,
                  label: t("tabPermits"),
                  count: permits.open,
                  content: permits.node,
                },
              ]
            : []),
          {
            value: "details",
            label: t("tabDetails"),
            content: (
              <div className="flex flex-col gap-6">
                <Card title={t("details")}>
                  <DescriptionList
                    items={[
                      { label: t("site"), value: project.site },
                      { label: t("manager"), value: project.manager ?? "—" },
                      {
                        label: t("plannedStart"),
                        value: project.plannedStart ? (
                          <DateText value={project.plannedStart} />
                        ) : (
                          "—"
                        ),
                      },
                      {
                        label: t("plannedEnd"),
                        value: project.plannedEnd ? <DateText value={project.plannedEnd} /> : "—",
                      },
                      ...(project.salesOffer?.number && project.salesOffer.opportunityId
                        ? [
                            {
                              label: t("salesOffer"),
                              value: (
                                <Link
                                  href={`/sales/opportunities/${project.salesOffer.opportunityId}?tab=offers`}
                                  className="font-medium text-primary hover:underline"
                                >
                                  {project.salesOffer.number}
                                </Link>
                              ),
                            },
                          ]
                        : []),
                      ...(project.salesOffer?.canOpenContract
                        ? [
                            {
                              label: t("salesContract"),
                              value: (
                                <Link
                                  href={`/sales/contracts/${project.salesOffer.contractId}`}
                                  className="font-medium text-primary hover:underline"
                                >
                                  {t("openContract")}
                                </Link>
                              ),
                            },
                          ]
                        : []),
                      ...(project.description
                        ? [
                            {
                              label: t("projectDescription"),
                              value: project.description,
                              wide: true,
                            },
                          ]
                        : []),
                    ]}
                  />
                </Card>
                <Card
                  title={t("files")}
                  actions={
                    (can.write || can.manage) && can.work && open ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        iconLeft={<Paperclip />}
                        onClick={() => setDialog("files")}
                      >
                        {t("task.addFiles")}
                      </Button>
                    ) : null
                  }
                >
                  <FileList
                    files={files.map((f) => ({
                      ...f,
                      name: f.task ? `${f.name} (${f.task})` : f.name,
                    }))}
                  />
                </Card>
              </div>
            ),
          },
        ]}
      />

      {openTask ? (
        <TaskDrawer
          key={openTask.id}
          task={openTask}
          open
          onClose={() => go({ task: null })}
          canWrite={can.write}
          canComment={can.work}
          projectOpen={open}
          assignees={assignees}
          departments={departments}
          actions={actions}
        />
      ) : null}

      {dialog === "edit" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setDialog(null)}
          formId="project-edit"
          title={t("edit")}
          schema={updateProjectSchema}
          defaults={{
            id: project.id,
            version: project.version,
            title: project.title,
            managerId: project.managerId,
            plannedStart: project.plannedStart,
            plannedEnd: project.plannedEnd,
            description: project.description ?? "",
          }}
          fields={[
            { name: "title", label: t("projectTitle"), required: true },
            { name: "managerId", label: t("manager"), kind: "select", options: staff },
            { name: "plannedStart", label: t("plannedStart"), kind: "date" },
            { name: "plannedEnd", label: t("plannedEnd"), kind: "date" },
            { name: "description", label: t("projectDescription"), kind: "textarea" },
          ]}
          action={actions.updateProject}
          success={t("saved")}
        />
      ) : null}
      {dialog === "task" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setDialog(null)}
          formId="task-create"
          title={t("task.new")}
          intro={t("task.newIntro")}
          schema={createTaskSchema}
          defaults={{
            projectId: project.id,
            stage: project.stage,
            title: "",
            assigneeId: null,
            departmentRole: null,
            dueOn: null,
            description: "",
          }}
          fields={[
            { name: "title", label: t("task.title"), required: true },
            {
              name: "stage",
              label: t("task.stage"),
              kind: "select",
              required: true,
              options: STAGES.map((s) => ({ value: s, label: stageLabel(s) })),
            },
            { name: "assigneeId", label: t("task.assignee"), kind: "search", options: assignees },
            {
              name: "departmentRole",
              label: t("task.department"),
              kind: "select",
              options: departments,
            },
            { name: "dueOn", label: t("task.dueOn"), kind: "date" },
            { name: "description", label: t("task.description"), kind: "textarea" },
          ]}
          action={actions.createTask}
          idempotent
          success={t("task.created")}
        />
      ) : null}
      {dialog === "files" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setDialog(null)}
          formId="project-files"
          title={t("task.addFiles")}
          schema={attachProjectFilesSchema}
          defaults={{ projectId: project.id, taskId: null, fileIds: [] }}
          fields={[
            {
              name: "fileIds",
              label: t("files"),
              kind: "files",
              required: true,
              upload: {
                purpose: "projects.files",
                accept: "image/*,application/pdf,video/mp4,video/quicktime",
                maxFiles: 20,
              },
            },
          ]}
          action={actions.attach}
          success={t("task.filesAdded")}
        />
      ) : null}
      <ConfirmDialog
        open={dialog === "advance"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={last ? t("complete") : t("completeStage", { stage: stageLabel(project.stage) })}
        description={
          last
            ? t("completeDescription")
            : gated
              ? gated.mayOverride
                ? t("prepaymentOverrideDescription")
                : t("prepaymentWaitDescription")
              : t("advanceDescription", {
                  next: stageLabel(STAGES[Math.min(stageIndex + 1, STAGES.length - 1)]!),
                })
        }
        confirmLabel={last ? t("complete") : t("advance")}
        requireReason={Boolean(gated?.mayOverride)}
        onConfirm={(reason) =>
          confirm(
            () =>
              actions.advance({
                id: project.id,
                from: project.stage,
                ...(gated?.mayOverride ? { reason } : {}),
              }),
            last ? t("completed") : t("advanced"),
          )
        }
      />
      <ConfirmDialog
        open={dialog === "back"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("stepBack")}
        description={t("stepBackDescription", {
          previous: stageLabel(STAGES[Math.max(stageIndex - 1, 0)]!),
        })}
        confirmLabel={t("stepBack")}
        requireReason
        onConfirm={(reason) =>
          confirm(
            () => actions.stepBack({ id: project.id, from: project.stage, reason: reason ?? "" }),
            t("steppedBack"),
          )
        }
      />
      <ConfirmDialog
        open={dialog === "hold"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("hold")}
        description={t("holdDescription")}
        confirmLabel={t("hold")}
        askReason
        onConfirm={(reason) =>
          confirm(
            () => actions.setProjectStatus({ id: project.id, status: "on_hold", reason }),
            t("held"),
          )
        }
      />
      <ConfirmDialog
        open={dialog === "resume"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("resume")}
        confirmLabel={t("resume")}
        onConfirm={() =>
          confirm(
            () => actions.setProjectStatus({ id: project.id, status: "active" }),
            t("resumed"),
          )
        }
      />
      <ConfirmDialog
        open={dialog === "cancel"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("cancelProject")}
        description={t("cancelDescription")}
        confirmLabel={t("cancelProject")}
        tone="danger"
        requireReason
        onConfirm={(reason) =>
          confirm(
            () => actions.setProjectStatus({ id: project.id, status: "cancelled", reason }),
            t("cancelled"),
          )
        }
      />
    </>
  );
}
