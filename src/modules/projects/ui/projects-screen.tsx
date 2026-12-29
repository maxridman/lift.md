"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  FilterBar,
  inList,
  KanbanBoard,
  PageHeader,
  type FilterSpec,
  filterRows,
  SchemaFormDrawer,
  sortByLabel,
  StatusBadge,
  type StatusOf,
  Tabs,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { createProjectFormSchema } from "../schemas";
import { PROJECT_STATUSES, STAGES, type Stage } from "../engine/stages";

/*
 * Projects (M4 phase 4): every project as a list, or the open ones on a
 * board by stage. The board only shows where projects are; a stage moves
 * forward on the project page, where it asks for confirmation.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface ProjectRowView {
  id: string;
  number: string;
  title: string;
  site: string;
  stage: Stage;
  status: StatusOf<"project">;
  manager: string | null;
  plannedEnd: string | null;
  /** Has an open task past its due day. */
  overdue: boolean;
}

export type ProjectsView = "list" | "board";

const tableDef = defineTableState({
  defaultSort: [],
  // Links from the overview (M7) land here filtered: f.stage, f.status, f.overdue.
  filters: { stage: "multi", status: "multi", overdue: "boolean" },
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

const spec: FilterSpec<ProjectRowView> = {
  search: (p) => `${p.number} ${p.title} ${p.site}`,
  filter: {
    stage: (p, v) => inList(v, p.stage),
    status: (p, v) => inList(v, p.status),
    overdue: (p, v) => p.overdue === v,
  },
};

const projectId = (p: ProjectRowView) => p.id;
const projectStage = (p: ProjectRowView) => p.stage;
const projectLabel = (p: ProjectRowView) => `${p.number} ${p.title}`;
const never = async () => undefined;

export function ProjectsScreen({
  view,
  projects,
  sites,
  managers,
  canManage,
  create,
}: {
  view: ProjectsView;
  projects: ProjectRowView[];
  sites: { value: string; label: string; hint?: string }[];
  managers: { value: string; label: string }[];
  canManage: boolean;
  create: Action;
}) {
  const t = useTranslations("projects");
  const tn = useTranslations("nav");
  const ts = useTranslations("status.project");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useTableUrlState(tableDef);
  const [creating, setCreating] = useState(false);
  const stageLabel = useCallback((s: Stage) => t(`stages.${s}`), [t]);
  const columns = STAGES.map((s) => ({ id: s, title: stageLabel(s) }));

  const statusLabel = useStatusLabel();
  const tableColumns: SortableColumn<ProjectRowView>[] = [
    {
      id: "number",
      header: t("number"),
      card: "title",
      hideable: false,
      nowrap: true,
      sortValue: (p) => p.number,
      cell: (p) => (
        <Link href={`/projects/${p.id}`} className="font-medium text-primary hover:underline">
          {p.number}
        </Link>
      ),
    },
    {
      id: "title",
      header: t("projectTitle"),
      card: "subtitle",
      sortValue: (p) => p.title,
      cell: (p) => p.title,
    },
    { id: "site", header: t("site"), sortValue: (p) => p.site, cell: (p) => p.site },
    {
      id: "stage",
      header: t("stage"),
      sortValue: (p) => STAGES.indexOf(p.stage),
      cell: (p) => stageLabel(p.stage),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (p) => statusLabel("project", p.status),
      cell: (p) => <StatusBadge domain="project" status={p.status} />,
    },
    {
      id: "manager",
      header: t("manager"),
      sortValue: (p) => p.manager,
      cell: (p) => p.manager ?? "—",
    },
    {
      id: "plannedEnd",
      header: t("plannedEnd"),
      nowrap: true,
      sortValue: (p) => p.plannedEnd,
      cell: (p) => (p.plannedEnd ? <DateText value={p.plannedEnd} /> : "—"),
    },
  ];

  const found = useMemo(() => filterRows(projects, state, spec), [projects, state]);
  const open = projects.filter((p) => p.status === "active" || p.status === "on_hold");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupProjects") }, { label: t("title") }]}
        actions={
          canManage ? (
            <Button data-guide="projects.new" iconLeft={<Plus />} onClick={() => setCreating(true)}>
              {t("new")}
            </Button>
          ) : null
        }
      />
      <Tabs<ProjectsView>
        value={view}
        onValueChange={(v) => {
          const params = new URLSearchParams(searchParams.toString());
          if (v === "list") params.delete("view");
          else params.set("view", v);
          const query = params.toString();
          router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
        }}
        items={[
          {
            value: "list",
            label: t("viewList"),
            count: projects.length,
            content: (
              <DataTable
                tableId="projects"
                label={t("title")}
                columns={tableColumns}
                rows={found}
                getRowId={projectId}
                state={state}
                onStateChange={setState}
                status="ready"
                empty={{ title: t("none"), description: canManage ? t("noneHint") : undefined }}
                toolbar={
                  <FilterBar
                    state={state}
                    onStateChange={setState}
                    searchPlaceholder={t("search")}
                    filters={[
                      {
                        id: "stage",
                        label: t("stage"),
                        kind: "multi",
                        options: STAGES.map((s) => ({ value: s, label: stageLabel(s) })),
                      },
                      {
                        id: "status",
                        label: t("status"),
                        kind: "multi",
                        options: sortByLabel(
                          PROJECT_STATUSES.map((s) => ({ value: s, label: ts(s) })),
                        ),
                      },
                      {
                        id: "overdue",
                        label: t("overdueFilter"),
                        kind: "boolean",
                        trueLabel: t("overdueYes"),
                        falseLabel: t("overdueNo"),
                      },
                    ]}
                  />
                }
              />
            ),
          },
          {
            value: "board",
            label: t("viewBoard"),
            count: open.length,
            content: (
              <KanbanBoard
                aria-label={t("boardLabel")}
                columns={columns}
                items={open}
                getId={projectId}
                getColumn={projectStage}
                getLabel={projectLabel}
                canMove={() => false}
                onMove={never}
                renderCard={(p) => (
                  <div className="flex flex-col gap-1 py-1">
                    <Link
                      href={`/projects/${p.id}`}
                      className="text-body font-medium text-primary hover:underline"
                    >
                      {p.number} · {p.title}
                    </Link>
                    <span className="text-secondary text-text-muted">{p.site}</span>
                    {p.status === "on_hold" ? (
                      <StatusBadge domain="project" status={p.status} />
                    ) : null}
                  </div>
                )}
              />
            ),
          },
        ]}
      />
      {creating ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setCreating(false)}
          formId="project-create"
          title={t("new")}
          intro={t("newIntro")}
          schema={createProjectFormSchema}
          defaults={{ title: "", site: "", managerId: null, plannedStart: null, plannedEnd: null }}
          fields={[
            { name: "title", label: t("projectTitle"), required: true },
            {
              name: "site",
              label: t("site"),
              kind: "search",
              required: true,
              options: sites,
              hint: t("siteHint"),
            },
            { name: "managerId", label: t("manager"), kind: "select", options: managers },
            { name: "plannedStart", label: t("plannedStart"), kind: "date" },
            { name: "plannedEnd", label: t("plannedEnd"), kind: "date" },
            { name: "description", label: t("projectDescription"), kind: "textarea" },
          ]}
          action={create}
          idempotent
          success={t("created")}
          onDone={(result) => {
            const id = (result as { id?: string } | undefined)?.id;
            if (id) router.push(`/projects/${id}`);
          }}
        />
      ) : null}
    </>
  );
}
