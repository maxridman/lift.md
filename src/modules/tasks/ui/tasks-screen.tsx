"use client";

import { CalendarDays, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  buttonVariants,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  FilterBar,
  Icon,
  inList,
  PageHeader,
  type FilterSpec,
  filterRows,
  SchemaFormDrawer,
  StatusBadge,
  type StatusOf,
  Tabs,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { TASK_PRIORITIES, type TaskPriority, TASK_STATUSES } from "../engine/tasks";
import { createTaskSchema } from "../schemas";
import {
  dueTimeFields,
  priorityField,
  PRIORITY_TONE,
  TaskDrawer,
  type TaskDrawerActions,
  targetField,
} from "./task-drawer";

/*
 * Tasks (ADR-076, ADR-083): what colleagues gave me, and what I gave them,
 * from the CRM, an @mention in Telegram or a roster, with my open project
 * tasks in the same list (CRM revision 2 PR F). A general task opens in a
 * drawer (notes, reminders); a project task opens on its project's board.
 * Urgent first; overdue due dates in the danger colour.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export type TasksSide = "mine" | "given" | "all";

export interface TaskView {
  id: string;
  version: number;
  title: string;
  description: string | null;
  status: StatusOf<"task">;
  /** Open, and its assignee took it on (bot v2, ADR-093). */
  inProgress?: boolean;
  assignee: string;
  givenBy: string;
  dueOn: string | null;
  /** Minutes after midnight (Chisinau), or null for a whole-day task (ADR-099). */
  dueMinute: number | null;
  /** The assignee's reminders, in minutes before the due time. */
  remindBefore: number[];
  createdAt: string;
  doneAt: string | null;
  source: TaskSourceView;
  priority: TaskPriority;
  /** Open and past its due day (Chisinau). */
  overdue: boolean;
  /** The lift or project it is about, with a link. */
  about: { kind: "elevator" | "project"; id: string; label: string; href: string } | null;
  /** The reader may change the lift or project in the edit form (sees the current one, if any). */
  canRelink: boolean;
  /** A project board task opens here, on its project (no drawer). */
  href: string | null;
  latestNote: { body: string; author: string; createdAt: string } | null;
  notes: number;
  reminders: { id: string; who: string; everyHours: number; nextAt: string; canStop: boolean }[];
  canSetDone: boolean;
  canReopen: boolean;
  canCancel: boolean;
  canEdit: boolean;
  canRemindAssignee: boolean;
}

export type TaskSourceView = "crm" | "telegram" | "roster" | "purchase" | "query" | "project";
const SOURCES: readonly TaskSourceView[] = [
  "crm",
  "telegram",
  "roster",
  "purchase",
  "query",
  "project",
];

export interface TaskScreenActions extends TaskDrawerActions {
  create: Action;
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: { status: "multi", source: "multi", priority: "multi", due: "single", project: "multi" },
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

const spec: FilterSpec<TaskView> = {
  search: (t) =>
    `${t.title} ${t.assignee} ${t.givenBy} ${t.about?.label ?? ""} ${t.latestNote?.body ?? ""}`,
  filter: {
    status: (t, v) => inList(v, t.status),
    source: (t, v) => inList(v, t.source),
    priority: (t, v) => inList(v, t.priority),
    project: (t, v) => inList(v, t.about?.href.startsWith("/projects/") ? t.about.href : ""),
    due: (t, v) =>
      v === "overdue"
        ? t.overdue
        : v === "dated"
          ? t.dueOn !== null
          : v === "none"
            ? !t.dueOn
            : true,
  },
};

export function TasksScreen({
  side,
  tasks,
  counts,
  canSeeAll,
  assignees,
  openTaskId,
  actions,
}: {
  side: TasksSide;
  tasks: TaskView[];
  counts: Partial<Record<TasksSide, number>>;
  canSeeAll: boolean;
  assignees: { value: string; label: string }[];
  openTaskId: string | null;
  actions: TaskScreenActions;
}) {
  const t = useTranslations("tasks");
  const tn = useTranslations("nav");
  const ts = useTranslations("status.task");
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useTableUrlState(tableDef);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(openTaskId);
  const found = useMemo(() => filterRows(tasks, state, spec), [tasks, state]);
  const open = tasks.find((x) => x.id === openId && x.href === null) ?? null;
  const projects = useMemo(() => {
    const seen = new Map<string, string>();
    for (const x of tasks) {
      if (x.about?.href.startsWith("/projects/")) seen.set(x.about.href, x.about.label);
    }
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [tasks]);

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<TaskView>[] = [
    {
      id: "title",
      header: t("title"),
      card: "title",
      hideable: false,
      sortValue: (task) => task.title,
      cell: (task) => (
        <div className="flex flex-col gap-0.5">
          {task.href ? (
            <Link href={task.href} className="text-left font-medium text-primary hover:underline">
              {task.title}
            </Link>
          ) : (
            <button
              type="button"
              className="text-left font-medium text-primary hover:underline"
              onClick={() => setOpenId(task.id)}
            >
              {task.title}
            </button>
          )}
          {task.latestNote ? (
            <span className="text-xs text-muted-foreground line-clamp-1">
              {t("latestNote", { author: task.latestNote.author, body: task.latestNote.body })}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: "priority",
      header: t("priority"),
      sortValue: (task) => TASK_PRIORITIES.indexOf(task.priority),
      cell: (task) => (
        <Badge tone={PRIORITY_TONE[task.priority]}>{t(`priorities.${task.priority}`)}</Badge>
      ),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (task) =>
        statusLabel(
          "task",
          task.status === "open" && task.inProgress ? "in_progress" : task.status,
        ),
      cell: (task) => (
        <StatusBadge
          domain="task"
          status={task.status === "open" && task.inProgress ? "in_progress" : task.status}
        />
      ),
    },
    {
      id: "assignee",
      header: t("assignee"),
      card: "subtitle",
      sortValue: (task) => task.assignee,
      cell: (task) => task.assignee,
    },
    {
      id: "givenBy",
      header: t("givenBy"),
      sortValue: (task) => task.givenBy,
      cell: (task) => task.givenBy,
    },
    {
      id: "about",
      header: t("about"),
      sortValue: (task) => task.about?.label,
      cell: (task) =>
        task.about ? (
          <Link href={task.about.href} className="text-primary hover:underline">
            {task.about.label}
          </Link>
        ) : (
          "—"
        ),
    },
    {
      id: "dueOn",
      header: t("dueOn"),
      nowrap: true,
      sortValue: (task) => task.dueOn,
      cell: (task) =>
        task.dueOn ? (
          <span className={task.overdue ? "font-medium text-danger" : undefined}>
            <DateText value={task.dueOn} />
            {task.overdue ? <span className="sr-only"> ({t("overdue")})</span> : null}
          </span>
        ) : (
          "—"
        ),
    },
    {
      id: "source",
      header: t("source"),
      sortValue: (task) => t(`sources.${task.source}`),
      cell: (task) => <Badge tone="neutral">{t(`sources.${task.source}`)}</Badge>,
    },
    {
      id: "createdAt",
      header: t("createdAt"),
      nowrap: true,
      sortValue: (task) => task.createdAt,
      cell: (task) => <DateText value={task.createdAt} format="relative" />,
    },
  ];

  const table = (
    <DataTable
      tableId="tasks"
      label={t("pageTitle")}
      columns={columns}
      rows={found}
      getRowId={(task) => task.id}
      state={state}
      onStateChange={setState}
      status="ready"
      empty={{ title: t(`none.${side}`), description: t("noneHint") }}
      toolbar={
        <FilterBar
          state={state}
          onStateChange={setState}
          searchPlaceholder={t("search")}
          filters={[
            {
              id: "status",
              label: t("status"),
              kind: "multi",
              options: TASK_STATUSES.map((s) => ({ value: s, label: ts(s) })),
            },
            {
              id: "source",
              label: t("source"),
              kind: "multi",
              options: SOURCES.map((s) => ({ value: s, label: t(`sources.${s}`) })),
            },
            {
              id: "priority",
              label: t("priority"),
              kind: "multi",
              options: TASK_PRIORITIES.map((p) => ({ value: p, label: t(`priorities.${p}`) })),
            },
            {
              id: "due",
              label: t("dueOn"),
              kind: "single",
              options: (["overdue", "dated", "none"] as const).map((d) => ({
                value: d,
                label: t(`dueFilter.${d}`),
              })),
            },
            ...(projects.length > 0
              ? [
                  {
                    id: "project",
                    label: t("project"),
                    kind: "multi" as const,
                    options: projects,
                  },
                ]
              : []),
          ]}
        />
      }
    />
  );
  const sides: TasksSide[] = canSeeAll ? ["mine", "given", "all"] : ["mine", "given"];

  return (
    <>
      <PageHeader
        title={t("pageTitle")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupOverview") }, { label: t("pageTitle") }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={side === "given" ? "/tasks?view=calendar&side=given" : "/tasks?view=calendar"}
              className={buttonVariants({ variant: "secondary" })}
              data-guide="tasks.calendar"
            >
              <Icon icon={CalendarDays} />
              {t("calendar.calendarView")}
            </Link>
            <Button iconLeft={<Plus />} onClick={() => setCreating(true)} data-guide="tasks.new">
              {t("new")}
            </Button>
          </div>
        }
      />
      <Tabs<TasksSide>
        value={side}
        onValueChange={(v) => router.replace(v === "mine" ? pathname : `${pathname}?side=${v}`)}
        items={sides.map((s) => ({
          value: s,
          label: t(`sides.${s}`),
          ...(counts[s] !== undefined ? { count: counts[s] } : {}),
          content: s === side ? table : null,
        }))}
      />
      {open ? (
        <TaskDrawer
          task={open}
          actions={actions}
          onClose={() => {
            setOpenId(null);
            // A link that opened this task (?task=) is spent once the drawer closes.
            if (openTaskId) router.replace(side === "mine" ? pathname : `${pathname}?side=${side}`);
          }}
        />
      ) : null}
      {creating ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setCreating(false)}
          formId="task-create"
          title={t("new")}
          intro={t("newIntro")}
          schema={createTaskSchema}
          defaults={{
            title: "",
            assigneeId: "",
            dueOn: null,
            dueTime: null,
            remindBefore: [],
            description: "",
            priority: "standard",
            about: null,
            elevatorId: null,
            projectId: null,
          }}
          fields={[
            { name: "title", label: t("title"), required: true },
            priorityField(t),
            {
              name: "assigneeId",
              label: t("assignee"),
              kind: "search",
              required: true,
              options: assignees,
            },
            ...(actions.searchTargets ? [targetField(t, actions.searchTargets)] : []),
            { name: "dueOn", label: t("dueOn"), kind: "date" },
            ...dueTimeFields(t),
            { name: "description", label: t("descriptionField"), kind: "textarea" },
          ]}
          action={actions.create}
          idempotent
          success={t("created")}
        />
      ) : null}
    </>
  );
}
