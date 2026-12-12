"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import {
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  PageHeader,
  useTableUrlState,
} from "@/ui";

import type { Stage } from "../engine/stages";

/*
 * My Tasks (M4 phase 4): open tasks given to me or to my department, on
 * projects that are still running. Each row opens the task on its project.
 */

export interface MyTaskView {
  id: string;
  projectId: string;
  project: string;
  title: string;
  stage: Stage;
  owner: string;
  dueOn: string | null;
}

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

const taskId = (task: MyTaskView) => task.id;

export function MyTasksScreen({ tasks }: { tasks: MyTaskView[] }) {
  const t = useTranslations("projects");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(tableDef);

  const columns: DataTableColumn<MyTaskView>[] = [
    {
      id: "title",
      header: t("task.title"),
      card: "title",
      hideable: false,
      cell: (task) => (
        <Link
          href={`/projects/${task.projectId}?task=${task.id}`}
          className="font-medium text-primary hover:underline"
        >
          {task.title}
        </Link>
      ),
    },
    { id: "project", header: t("myTasks.project"), card: "subtitle", cell: (task) => task.project },
    { id: "stage", header: t("task.stage"), cell: (task) => t(`stages.${task.stage}`) },
    { id: "owner", header: t("myTasks.givenTo"), cell: (task) => task.owner },
    {
      id: "dueOn",
      header: t("task.dueOn"),
      nowrap: true,
      cell: (task) => (task.dueOn ? <DateText value={task.dueOn} /> : "—"),
    },
  ];

  return (
    <>
      <PageHeader
        title={tn("myTasks")}
        description={t("myTasks.description")}
        breadcrumbs={[{ label: tn("groupProjects") }, { label: tn("myTasks") }]}
      />
      <DataTable
        tableId="my-tasks"
        label={tn("myTasks")}
        columns={columns}
        page={{ items: tasks, nextCursor: null }}
        getRowId={taskId}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("myTasks.none"), description: t("myTasks.noneHint") }}
      />
    </>
  );
}
