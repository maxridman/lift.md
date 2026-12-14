"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  defineTableState,
  type FilterValue,
  FilterBar,
  inList,
  KanbanBoard,
  type KanbanMove,
  MoneyText,
  PageHeader,
  type QuerySpec,
  runQuery,
  SchemaFormDrawer,
  sortByLabel,
  StatusBadge,
  Tabs,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { OPPORTUNITY_SOURCES, OPPORTUNITY_STAGES, type OpportunityStage } from "../engine/pipeline";
import { createLeadFormSchema } from "../schemas";
import { MOVABLE_TO, type SalesView } from "./view";

/*
 * The sales board (M6 phase 3): every open opportunity by column, plus won
 * and lost ones of the last 90 days; the same cards as a list. Dropping a
 * card on Lost asks for the reason; Won comes only from an approved offer.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface OpportunityCardView {
  id: string;
  number: string;
  title: string;
  stage: OpportunityStage;
  /** The client's name, else the prospect's. */
  who: string;
  owner: string | null;
  estimatedBani: bigint | null;
  source: string | null;
  /** The day it was created (Chisinau). */
  createdOn: string;
}

export interface SalesActions {
  createLead: Action;
  move: Action;
  markLost: Action;
}

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  // Links from the overview (M7) land here filtered: f.stage, f.source, f.created.
  filters: { stage: "multi", source: "multi", created: "dateRange" },
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

/** Inclusive on both ends; an open end has no limit. */
function inDays(value: FilterValue, day: string): boolean {
  if (typeof value !== "object" || Array.isArray(value)) return true;
  return day >= value.from && (value.to === null || day <= value.to);
}

const spec: QuerySpec<OpportunityCardView> = {
  id: (o) => o.id,
  search: (o) => `${o.number} ${o.title} ${o.who}`,
  sort: {},
  filter: {
    stage: (o, v) => inList(v, o.stage),
    source: (o, v) => (o.source === null ? false : inList(v, o.source)),
    created: (o, v) => inDays(v, o.createdOn),
  },
};

const cardId = (o: OpportunityCardView) => o.id;
const cardStage = (o: OpportunityCardView) => o.stage;
const cardLabel = (o: OpportunityCardView) => `${o.number} ${o.title}`;

export function SalesScreen({
  view,
  opportunities,
  sites,
  owners,
  canWrite,
  actions,
}: {
  view: SalesView;
  opportunities: OpportunityCardView[];
  sites: { value: string; label: string; hint?: string }[];
  owners: { value: string; label: string }[];
  canWrite: boolean;
  actions: SalesActions;
}) {
  const t = useTranslations("sales");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [creating, setCreating] = useState(false);
  const page = useMemo(() => runQuery(opportunities, state, spec), [opportunities, state]);
  const [losing, setLosing] = useState<OpportunityCardView | null>(null);
  const stageLabel = useCallback((s: OpportunityStage) => t(`stages.${s}`), [t]);
  // Won comes only from an approved offer, so no card is moved there by hand.
  const columns = OPPORTUNITY_STAGES.map((s) => ({
    id: s,
    title: stageLabel(s),
    locked: s === "won",
  }));
  const movable = useCallback(
    (o: OpportunityCardView) => canWrite && MOVABLE_TO.has(o.stage),
    [canWrite],
  );

  const onMove = async ({ id, columnId, index }: KanbanMove) => {
    const card = opportunities.find((o) => o.id === id);
    if (!card) throw new Error("unknown card");
    if (columnId === "lost") {
      // The card goes back for now; it moves once the reason is given.
      setLosing(card);
      return false;
    }
    return run(
      () => actions.move({ id, from: card.stage, stage: columnId, position: index }),
      t("moved"),
    );
  };

  const tableColumns: DataTableColumn<OpportunityCardView>[] = [
    {
      id: "number",
      header: t("number"),
      card: "title",
      hideable: false,
      nowrap: true,
      cell: (o) => (
        <Link
          href={`/sales/opportunities/${o.id}`}
          className="font-medium text-primary hover:underline"
        >
          {o.number}
        </Link>
      ),
    },
    { id: "title", header: t("opportunityTitle"), card: "subtitle", cell: (o) => o.title },
    { id: "who", header: t("who"), cell: (o) => o.who },
    {
      id: "stage",
      header: t("stage"),
      card: "badge",
      cell: (o) => <StatusBadge domain="opportunity" status={o.stage} />,
    },
    { id: "owner", header: t("owner"), cell: (o) => o.owner ?? "—" },
    {
      id: "estimated",
      header: t("estimated"),
      align: "end",
      nowrap: true,
      cell: (o) => (o.estimatedBani === null ? "—" : <MoneyText bani={o.estimatedBani} />),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupSales") }, { label: t("title") }]}
        actions={
          canWrite ? (
            <Button iconLeft={<Plus />} onClick={() => setCreating(true)}>
              {t("newLead")}
            </Button>
          ) : null
        }
      />
      <Tabs<SalesView>
        value={view}
        onValueChange={(v) => {
          const params = new URLSearchParams(searchParams.toString());
          if (v === "board") params.delete("view");
          else params.set("view", v);
          const query = params.toString();
          router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
        }}
        items={[
          {
            value: "board",
            label: t("viewBoard"),
            count: opportunities.filter((o) => MOVABLE_TO.has(o.stage)).length,
            content: (
              <KanbanBoard
                aria-label={t("boardLabel")}
                columns={columns}
                items={opportunities}
                getId={cardId}
                getColumn={cardStage}
                getLabel={cardLabel}
                canMove={movable}
                onMove={onMove}
                renderCard={(o) => (
                  <div className="flex flex-col gap-1 py-1">
                    <Link
                      href={`/sales/opportunities/${o.id}`}
                      className="text-body font-medium text-primary hover:underline"
                    >
                      {o.number} · {o.title}
                    </Link>
                    <span className="text-secondary text-text-muted">
                      {o.who}
                      {o.owner ? ` · ${o.owner}` : ""}
                    </span>
                    {o.estimatedBani !== null ? (
                      <span className="text-secondary">
                        <MoneyText bani={o.estimatedBani} />
                      </span>
                    ) : null}
                  </div>
                )}
              />
            ),
          },
          {
            value: "list",
            label: t("viewList"),
            count: opportunities.length,
            content: (
              <DataTable
                tableId="sales"
                label={t("title")}
                columns={tableColumns}
                page={page}
                getRowId={cardId}
                state={state}
                onStateChange={setState}
                status="ready"
                empty={{ title: t("none"), description: canWrite ? t("noneHint") : undefined }}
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
                        options: OPPORTUNITY_STAGES.map((s) => ({
                          value: s,
                          label: t(`stages.${s}`),
                        })),
                      },
                      {
                        id: "source",
                        label: t("source"),
                        kind: "multi",
                        options: sortByLabel(
                          OPPORTUNITY_SOURCES.map((s) => ({ value: s, label: t(`sources.${s}`) })),
                        ),
                      },
                      { id: "created", label: t("created"), kind: "dateRange" },
                    ]}
                  />
                }
              />
            ),
          },
        ]}
      />
      {creating ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setCreating(false)}
          formId="lead-create"
          title={t("newLead")}
          intro={t("newLeadIntro")}
          schema={createLeadFormSchema}
          defaults={{
            title: "",
            site: null,
            prospectName: "",
            prospectPhone: "",
            prospectEmail: "",
            source: "phone",
            ownerId: null,
            estimatedBani: null,
            notes: "",
          }}
          fields={[
            { name: "title", label: t("opportunityTitle"), required: true },
            {
              name: "prospectName",
              label: t("prospectName"),
              hint: t("prospectHint"),
              conditional: true,
            },
            { name: "prospectPhone", label: t("prospectPhone"), kind: "tel" },
            { name: "prospectEmail", label: t("prospectEmail"), kind: "email" },
            {
              name: "site",
              label: t("site"),
              kind: "search",
              options: sites,
              hint: t("siteHint"),
            },
            {
              name: "source",
              label: t("source"),
              kind: "select",
              required: true,
              options: OPPORTUNITY_SOURCES.map((s) => ({ value: s, label: t(`sources.${s}`) })),
            },
            {
              name: "ownerId",
              label: t("owner"),
              kind: "select",
              options: owners,
              hint: t("ownerHint"),
            },
            { name: "estimatedBani", label: t("estimated"), kind: "money" },
            { name: "notes", label: t("notes"), kind: "textarea" },
          ]}
          action={actions.createLead}
          idempotent
          success={t("leadCreated")}
          onDone={(result) => {
            const id = (result as { id?: string } | undefined)?.id;
            if (id) router.push(`/sales/opportunities/${id}`);
          }}
        />
      ) : null}
      <ConfirmDialog
        open={losing !== null}
        onOpenChange={(o) => !o && setLosing(null)}
        title={t("markLost")}
        description={losing ? t("markLostDescription", { number: losing.number }) : undefined}
        confirmLabel={t("markLost")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          if (!losing) return;
          // A failure is shown by the runner and keeps the dialog open with the reason.
          await run(() => actions.markLost({ id: losing.id, reason: reason ?? "" }), t("lost"));
          setLosing(null);
        }}
      />
    </>
  );
}
