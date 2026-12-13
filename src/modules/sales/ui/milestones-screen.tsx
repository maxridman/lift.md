"use client";

import { useTranslations } from "next-intl";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import {
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  MoneyText,
  PageHeader,
  StatusBadge,
  Tabs,
  useTableUrlState,
} from "@/ui";

import { useDueLabel } from "./offers-panel";
import { MILESTONE_TABS, type MilestoneTab } from "./view";

/** One payment milestone for accounting (serializable, names resolved by the page). */
export interface MilestoneRowView {
  id: string;
  label: string;
  amountBani: bigint;
  dueKind: string;
  dueStage: string | null;
  dueOn: string | null;
  /** When it became due (signing or stage), else null. */
  dueAt: string | null;
  due: boolean;
  client: string;
  offerNumber: string;
  opportunityId: string | null;
  registerNumber: string | null;
}

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

/**
 * Payment milestones of installation contracts (M6 phase 7, ADR-059), for
 * accounting to invoice by hand until M8: due ones first.
 */
export function MilestonesScreen({ tab, rows }: { tab: MilestoneTab; rows: MilestoneRowView[] }) {
  const t = useTranslations("sales.milestonesPage");
  const when = useDueLabel();
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useTableUrlState(tableDef);
  const start = state.cursor ? Number(state.cursor) : 0;
  const page = {
    items: rows.slice(start, start + state.pageSize),
    nextCursor: start + state.pageSize < rows.length ? String(start + state.pageSize) : null,
  };
  const columns: DataTableColumn<MilestoneRowView>[] = [
    {
      id: "label",
      header: t("milestone"),
      card: "title",
      hideable: false,
      cell: (m) => <span className="font-medium">{m.label}</span>,
    },
    { id: "client", header: t("client"), card: "subtitle", cell: (m) => m.client },
    {
      id: "contract",
      header: t("contract"),
      nowrap: true,
      cell: (m) => {
        const label = m.registerNumber ? `${m.registerNumber} · ${m.offerNumber}` : m.offerNumber;
        return m.opportunityId ? (
          <Link
            href={`/sales/opportunities/${m.opportunityId}?tab=offers`}
            className="text-primary hover:underline"
          >
            {label}
          </Link>
        ) : (
          label
        );
      },
    },
    { id: "when", header: t("when"), cell: (m) => when(m) },
    {
      id: "dueAt",
      header: t("dueSince"),
      nowrap: true,
      cell: (m) =>
        m.dueAt ? (
          <DateText value={m.dueAt} />
        ) : m.due && m.dueOn ? (
          <DateText value={m.dueOn} />
        ) : (
          "—"
        ),
    },
    {
      id: "amount",
      header: t("amount"),
      align: "end",
      nowrap: true,
      cell: (m) => <MoneyText bani={m.amountBani} />,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      cell: (m) => <StatusBadge domain="milestone" status={m.due ? "due" : "upcoming"} />,
    },
  ];
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("title") }]}
      />
      <Tabs
        panels={false}
        value={tab}
        onValueChange={(v) => router.push(`${pathname}?tab=${v}`)}
        items={MILESTONE_TABS.map((v) => ({ value: v, label: t(`tabs.${v}`), content: null }))}
      />
      <DataTable
        tableId={`sales-milestones-${tab}`}
        label={t(`tabs.${tab}`)}
        columns={columns}
        page={page}
        getRowId={(m) => m.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t(`empty.${tab}`) }}
      />
    </>
  );
}
