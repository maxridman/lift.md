"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { Link } from "@/i18n/navigation";
import {
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  FilterBar,
  inList,
  PageHeader,
  type FilterSpec,
  filterRows,
  StatusBadge,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import type { ClientRegisterChange } from "../service/company";

/** Serializable row handed from the server page. */
export type RegisterChangeRowView = ClientRegisterChange;

const KINDS = ["status", "removed", "leaders", "founders"] as const;

const tableDef = defineTableState({
  defaultSort: [{ id: "snapshotDate", desc: true }],
  filters: { kind: "multi" },
  pageSizes: [25, 50, 100],
  defaultPageSize: 50,
});

const rowId = (r: RegisterChangeRowView) => `${r.clientId}|${r.kind}|${r.snapshotDate ?? ""}`;

const spec: FilterSpec<RegisterChangeRowView> = {
  search: (r) => `${r.clientName} ${r.companyName} ${r.idno} ${r.newValue ?? ""}`,
  filter: { kind: (r, v) => inList(v, r.kind) },
};

/**
 * Register Changes (companydir.watch, ADR-062): our clients whose company
 * status, leaders or founders changed in the recent state-register
 * snapshots. Values are the register's own, as of the snapshot date.
 */
export function RegisterChangesScreen({ rows }: { rows: RegisterChangeRowView[] }) {
  const t = useTranslations("register.changes");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(tableDef);
  const found = useMemo(() => filterRows(rows, state, spec), [rows, state]);
  const statusLabel = useStatusLabel();
  /** A company status reads as its badge; names read as they are. */
  const text = (r: RegisterChangeRowView, v: string | null) =>
    v && (r.kind === "status" || r.kind === "removed") ? statusLabel("company", v as "active") : v;
  const value = (r: RegisterChangeRowView, v: string | null) => {
    if (v === null || v === "") return "—";
    if (r.kind === "status" || r.kind === "removed") {
      return <StatusBadge domain="company" status={v as "active"} />;
    }
    return <span className="break-words">{v}</span>;
  };

  const columns: SortableColumn<RegisterChangeRowView>[] = [
    {
      id: "snapshotDate",
      header: t("snapshotDate"),
      nowrap: true,
      sortValue: (r) => r.snapshotDate,
      cell: (r) => (r.snapshotDate ? <DateText value={r.snapshotDate} /> : "—"),
    },
    {
      id: "client",
      header: t("client"),
      card: "title",
      hideable: false,
      sortValue: (r) => r.clientName,
      cell: (r) => (
        <Link href={`/register/clients/${r.clientId}`} className="text-primary hover:underline">
          {r.clientName}
        </Link>
      ),
    },
    {
      id: "idno",
      header: t("idno"),
      nowrap: true,
      card: "subtitle",
      sortValue: (r) => r.idno,
      cell: (r) => <span className="numeric">{r.idno}</span>,
    },
    {
      id: "kind",
      header: t("kind"),
      card: "badge",
      sortValue: (r) => t(`kinds.${r.kind}`),
      cell: (r) => t(`kinds.${r.kind}`),
    },
    {
      id: "before",
      header: t("before"),
      sortValue: (r) => text(r, r.oldValue),
      cell: (r) => value(r, r.oldValue),
    },
    {
      id: "after",
      header: t("after"),
      sortValue: (r) => text(r, r.newValue),
      cell: (r) => value(r, r.newValue),
    },
    {
      id: "status",
      header: t("statusNow"),
      sortValue: (r) => statusLabel("company", r.status as "active"),
      cell: (r) => <StatusBadge domain="company" status={r.status as "active"} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupRegister") }, { label: t("title") }]}
      />
      <DataTable
        tableId="register-changes"
        label={t("title")}
        columns={columns}
        rows={found}
        getRowId={rowId}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty"), description: t("emptyHint") }}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("search")}
            filters={[
              {
                id: "kind",
                label: t("kind"),
                kind: "multi",
                options: KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })),
              },
            ]}
          />
        }
      />
    </>
  );
}
