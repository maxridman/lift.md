"use client";

import { Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  PageHeader,
  type QuerySpec,
  runQuery,
  StatusBadge,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import type { SnapshotView } from "../service/watch";

const tableDef = defineTableState({
  sortable: ["startedAt"],
  defaultSort: [{ id: "startedAt", desc: true }],
  filters: {},
  pageSizes: [25, 50, 100],
  defaultPageSize: 25,
});

const spec: QuerySpec<SnapshotView> = {
  id: (s) => s.id,
  search: (s) => `${s.snapshotDate ?? ""} ${s.outcome} ${s.rejectReason ?? ""}`,
  sort: { startedAt: (s) => s.startedAt },
  filter: {},
};

const count = (n: number | null) => (n === null ? "—" : <span className="numeric">{n}</span>);

/**
 * The state-register import report (companydir.sync, ADR-062): every run with
 * its snapshot date, outcome, counts and parse warnings, and "Run Import Now".
 */
export function ImportReportScreen({
  snapshots,
  requestSync,
}: {
  snapshots: SnapshotView[];
  requestSync: () => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("companydir.imports");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [busy, setBusy] = useState(false);
  const page = runQuery(snapshots, state, spec);

  const columns: DataTableColumn<SnapshotView>[] = [
    {
      id: "startedAt",
      header: t("startedAt"),
      sortable: true,
      nowrap: true,
      card: "title",
      hideable: false,
      cell: (s) => <DateText value={s.startedAt} format="datetime" />,
    },
    {
      id: "snapshotDate",
      header: t("snapshotDate"),
      nowrap: true,
      card: "subtitle",
      cell: (s) => (s.snapshotDate ? <DateText value={s.snapshotDate} /> : "—"),
    },
    {
      id: "outcome",
      header: t("outcome"),
      card: "badge",
      cell: (s) => <StatusBadge domain="registerImport" status={s.outcome as "applied"} />,
    },
    { id: "trigger", header: t("trigger"), cell: (s) => (s.manual ? t("manual") : t("scheduled")) },
    { id: "rowsTotal", header: t("rowsTotal"), align: "end", cell: (s) => count(s.rowsTotal) },
    { id: "rowsNew", header: t("rowsNew"), align: "end", cell: (s) => count(s.rowsNew) },
    {
      id: "rowsChanged",
      header: t("rowsChanged"),
      align: "end",
      cell: (s) => count(s.rowsChanged),
    },
    {
      id: "rowsRemoved",
      header: t("rowsRemoved"),
      align: "end",
      cell: (s) => count(s.rowsRemoved),
    },
    {
      id: "warnings",
      header: t("warnings"),
      cell: (s) => {
        const entries = Object.entries(s.warnings);
        if (s.rejectReason) return <span className="text-warning">{s.rejectReason}</span>;
        if (entries.length === 0) return "—";
        return (
          <ul className="flex flex-col gap-0.5">
            {entries.map(([code, n]) => (
              <li key={code}>
                <span className="font-mono">{code}</span>: <span className="numeric">{n}</span>
              </li>
            ))}
          </ul>
        );
      },
    },
  ];

  const start = async () => {
    setBusy(true);
    try {
      await run(requestSync, t("queued"));
    } catch {
      // reported by the runner
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <Button iconLeft={<Play />} loading={busy} onClick={() => void start()}>
            {t("runNow")}
          </Button>
        }
      />
      <Alert tone="info">{t("runNowHint")}</Alert>
      <DataTable
        tableId="companydir-imports"
        label={t("title")}
        columns={columns}
        page={page}
        getRowId={(s) => s.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty") }}
      />
    </>
  );
}
