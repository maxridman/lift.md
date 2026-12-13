"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { Link } from "@/i18n/navigation";
import {
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  FilterBar,
  inList,
  PageHeader,
  type QuerySpec,
  runQuery,
  StatusBadge,
  useTableUrlState,
} from "@/ui";

import type { ClientRegisterChange } from "../service/company";

/** Serializable row handed from the server page. */
export type RegisterChangeRowView = ClientRegisterChange;

const KINDS = ["status", "removed", "leaders", "founders"] as const;

const tableDef = defineTableState({
  sortable: ["snapshotDate", "client"],
  defaultSort: [{ id: "snapshotDate", desc: true }],
  filters: { kind: "multi" },
  pageSizes: [25, 50, 100],
  defaultPageSize: 50,
});

const rowId = (r: RegisterChangeRowView) => `${r.clientId}|${r.kind}|${r.snapshotDate ?? ""}`;

const spec: QuerySpec<RegisterChangeRowView> = {
  id: rowId,
  search: (r) => `${r.clientName} ${r.companyName} ${r.idno} ${r.newValue ?? ""}`,
  sort: {
    snapshotDate: (r) => r.snapshotDate ?? "",
    client: (r) => r.clientName,
  },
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
  const page = useMemo(() => runQuery(rows, state, spec), [rows, state]);
  const value = (r: RegisterChangeRowView, v: string | null) => {
    if (v === null || v === "") return "—";
    if (r.kind === "status" || r.kind === "removed") {
      return <StatusBadge domain="company" status={v as "active"} />;
    }
    return <span className="break-words">{v}</span>;
  };

  const columns: DataTableColumn<RegisterChangeRowView>[] = [
    {
      id: "snapshotDate",
      header: t("snapshotDate"),
      sortable: true,
      nowrap: true,
      cell: (r) => (r.snapshotDate ? <DateText value={r.snapshotDate} /> : "—"),
    },
    {
      id: "client",
      header: t("client"),
      sortable: true,
      card: "title",
      hideable: false,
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
      cell: (r) => <span className="numeric">{r.idno}</span>,
    },
    { id: "kind", header: t("kind"), card: "badge", cell: (r) => t(`kinds.${r.kind}`) },
    { id: "before", header: t("before"), cell: (r) => value(r, r.oldValue) },
    { id: "after", header: t("after"), cell: (r) => value(r, r.newValue) },
    {
      id: "status",
      header: t("statusNow"),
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
        page={page}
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
