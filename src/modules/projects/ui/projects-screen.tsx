"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  KanbanBoard,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  type StatusOf,
  Tabs,
  useTableUrlState,
} from "@/ui";

import { createProjectFormSchema } from "../schemas";
import { STAGES, type Stage } from "../engine/stages";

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
}

export type ProjectsView = "list" | "board";

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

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
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useTableUrlState(tableDef);
  const [creating, setCreating] = useState(false);
  const stageLabel = useCallback((s: Stage) => t(`stages.${s}`), [t]);
  const columns = STAGES.map((s) => ({ id: s, title: stageLabel(s) }));

  const tableColumns: DataTableColumn<ProjectRowView>[] = [
    {
      id: "number",
      header: t("number"),
      card: "title",
      hideable: false,
      nowrap: true,
      cell: (p) => (
        <Link href={`/projects/${p.id}`} className="font-medium text-primary hover:underline">
          {p.number}
        </Link>
      ),
    },
    { id: "title", header: t("projectTitle"), card: "subtitle", cell: (p) => p.title },
    { id: "site", header: t("site"), cell: (p) => p.site },
    { id: "stage", header: t("stage"), cell: (p) => stageLabel(p.stage) },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      cell: (p) => <StatusBadge domain="project" status={p.status} />,
    },
    { id: "manager", header: t("manager"), cell: (p) => p.manager ?? "—" },
    {
      id: "plannedEnd",
      header: t("plannedEnd"),
      nowrap: true,
      cell: (p) => (p.plannedEnd ? <DateText value={p.plannedEnd} /> : "—"),
    },
  ];

  const open = projects.filter((p) => p.status === "active" || p.status === "on_hold");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupProjects") }, { label: t("title") }]}
        actions={
          canManage ? (
            <Button iconLeft={<Plus />} onClick={() => setCreating(true)}>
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
                page={{ items: projects, nextCursor: null }}
                getRowId={projectId}
                state={state}
                onStateChange={setState}
                status="ready"
                empty={{ title: t("none"), description: canManage ? t("noneHint") : undefined }}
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
