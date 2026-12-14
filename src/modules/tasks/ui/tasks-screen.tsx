"use client";

import { Check, Pencil, Plus, RotateCcw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  DescriptionList,
  Drawer,
  FilterBar,
  inList,
  PageHeader,
  type QuerySpec,
  runQuery,
  SchemaFormDrawer,
  StatusBadge,
  type StatusOf,
  Tabs,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { TASK_STATUSES } from "../engine/tasks";
import { createTaskSchema, updateTaskSchema } from "../schemas";

/*
 * Tasks (ADR-076): what colleagues gave me, and what I gave them, from the
 * CRM or an @mention in Telegram. A row opens the task; the person it was
 * given to marks it done; the giver edits or cancels it.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export type TasksSide = "mine" | "given" | "all";

export interface TaskView {
  id: string;
  version: number;
  title: string;
  description: string | null;
  status: StatusOf<"task">;
  assignee: string;
  givenBy: string;
  dueOn: string | null;
  createdAt: string;
  doneAt: string | null;
  source: "crm" | "telegram";
  /** The lift or project it is about, with a link. */
  about: { label: string; href: string } | null;
  canSetDone: boolean;
  canReopen: boolean;
  canCancel: boolean;
  canEdit: boolean;
}

export interface TaskScreenActions {
  create: Action;
  update: Action;
  setStatus: Action;
}

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: { status: "multi" },
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

const spec: QuerySpec<TaskView> = {
  id: (t) => t.id,
  search: (t) => `${t.title} ${t.assignee} ${t.givenBy} ${t.about?.label ?? ""}`,
  sort: {},
  filter: { status: (t, v) => inList(v, t.status) },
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
  const page = useMemo(() => runQuery(tasks, state, spec), [tasks, state]);
  const open = tasks.find((x) => x.id === openId) ?? null;

  const columns: DataTableColumn<TaskView>[] = [
    {
      id: "title",
      header: t("title"),
      card: "title",
      hideable: false,
      cell: (task) => (
        <button
          type="button"
          className="text-left font-medium text-primary hover:underline"
          onClick={() => setOpenId(task.id)}
        >
          {task.title}
        </button>
      ),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      cell: (task) => <StatusBadge domain="task" status={task.status} />,
    },
    { id: "assignee", header: t("assignee"), card: "subtitle", cell: (task) => task.assignee },
    { id: "givenBy", header: t("givenBy"), cell: (task) => task.givenBy },
    {
      id: "about",
      header: t("about"),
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
      cell: (task) => (task.dueOn ? <DateText value={task.dueOn} /> : "—"),
    },
    {
      id: "source",
      header: t("source"),
      cell: (task) => <Badge tone="neutral">{t(`sources.${task.source}`)}</Badge>,
    },
    {
      id: "createdAt",
      header: t("createdAt"),
      nowrap: true,
      cell: (task) => <DateText value={task.createdAt} format="relative" />,
    },
  ];

  const table = (
    <DataTable
      tableId="tasks"
      label={t("pageTitle")}
      columns={columns}
      page={page}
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
          <Button iconLeft={<Plus />} onClick={() => setCreating(true)}>
            {t("new")}
          </Button>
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
          defaults={{ title: "", assigneeId: "", dueOn: null, description: "" }}
          fields={[
            { name: "title", label: t("title"), required: true },
            {
              name: "assigneeId",
              label: t("assignee"),
              kind: "search",
              required: true,
              options: assignees,
            },
            { name: "dueOn", label: t("dueOn"), kind: "date" },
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

function TaskDrawer({
  task,
  actions,
  onClose,
}: {
  task: TaskView;
  actions: TaskScreenActions;
  onClose: () => void;
}) {
  const t = useTranslations("tasks");
  const run = useActionRunner();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const status = async (next: "open" | "done" | "cancelled", done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await run(
        () => actions.setStatus({ id: task.id, status: next, version: task.version }),
        done,
      );
    } catch {
      // The problem is already shown.
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Drawer open onOpenChange={(o) => !o && onClose()} title={task.title}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge domain="task" status={task.status} />
            {task.canSetDone && task.status === "open" ? (
              <Button
                size="sm"
                iconLeft={<Check />}
                disabled={busy}
                onClick={() => status("done", t("doneOk"))}
              >
                {t("markDone")}
              </Button>
            ) : null}
            {task.canReopen && task.status !== "open" ? (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<RotateCcw />}
                disabled={busy}
                onClick={() => status("open", t("reopened"))}
              >
                {t("reopen")}
              </Button>
            ) : null}
            {task.canEdit && task.status === "open" ? (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<Pencil />}
                onClick={() => setEditing(true)}
              >
                {t("edit")}
              </Button>
            ) : null}
            {task.canCancel && task.status === "open" ? (
              <Button
                size="sm"
                variant="ghost"
                iconLeft={<X />}
                disabled={busy}
                onClick={() => status("cancelled", t("cancelledOk"))}
              >
                {t("cancel")}
              </Button>
            ) : null}
          </div>
          <DescriptionList
            columns={2}
            items={[
              { label: t("assignee"), value: task.assignee },
              { label: t("givenBy"), value: task.givenBy },
              {
                label: t("about"),
                value: task.about ? (
                  <Link href={task.about.href} className="text-primary hover:underline">
                    {task.about.label}
                  </Link>
                ) : (
                  "—"
                ),
              },
              { label: t("dueOn"), value: task.dueOn ? <DateText value={task.dueOn} /> : "—" },
              { label: t("source"), value: t(`sources.${task.source}`) },
              { label: t("createdAt"), value: <DateText value={task.createdAt} /> },
              ...(task.description
                ? [{ label: t("descriptionField"), value: task.description, wide: true }]
                : []),
            ]}
          />
        </div>
      </Drawer>
      {editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setEditing(false)}
          formId="task-edit"
          title={t("edit")}
          schema={updateTaskSchema}
          defaults={{
            id: task.id,
            version: task.version,
            title: task.title,
            description: task.description ?? "",
            dueOn: task.dueOn,
          }}
          fields={[
            { name: "title", label: t("title"), required: true },
            { name: "dueOn", label: t("dueOn"), kind: "date" },
            { name: "description", label: t("descriptionField"), kind: "textarea" },
          ]}
          action={actions.update}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
