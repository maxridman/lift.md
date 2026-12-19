"use client";

import { Download } from "lucide-react";
import { useTranslations } from "next-intl";

import { formatDateTime } from "@/platform/dates";

import {
  Alert,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  formatBytes,
  PageHeader,
  type QuerySpec,
  runQuery,
  useTableUrlState,
} from "@/ui";

import type { DumpEntry } from "../engine/dumps";
import type { BackupsView } from "../service/backups";

const tableDef = defineTableState({
  sortable: ["takenAt"],
  defaultSort: [{ id: "takenAt", desc: true }],
  filters: {},
  pageSizes: [25, 50, 100],
  defaultPageSize: 50,
});

const spec: QuerySpec<DumpEntry> = {
  id: (r) => r.key,
  search: (r) => r.date,
  sort: { takenAt: (r) => r.takenAt.getTime() },
  filter: {},
};

/** `GET /api/v1/admin/backups/download`: 302 to a 5-minute link to the sealed dump. */
const downloadHref = (key: string) =>
  `/api/v1/admin/backups/download?key=${encodeURIComponent(key)}`;

/**
 * Administration > Backups (ADR-096): when the last off-site dump was made,
 * a warning when last night's is missing, and a download link per dump.
 * No restore here: restoring follows docs/runbooks/restore.md.
 */
export function BackupsScreen({ view }: { view: BackupsView }) {
  const t = useTranslations("backups");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(tableDef);
  const dumps = view.configured && view.reachable ? view.dumps : [];
  const page = runQuery(dumps, state, spec);

  const columns: DataTableColumn<DumpEntry>[] = [
    {
      id: "takenAt",
      header: t("takenAt"),
      sortable: true,
      cell: (r) => <DateText value={r.takenAt} format="datetime" />,
    },
    { id: "size", header: t("size"), align: "end", cell: (r) => formatBytes(r.size) },
    {
      id: "download",
      header: t("download"),
      cell: (r) => (
        <a
          href={downloadHref(r.key)}
          className="inline-flex items-center gap-1 text-primary hover:underline"
        >
          <Download aria-hidden className="size-4" />
          {t("downloadOne")}
        </a>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
      />
      {!view.configured ? (
        <Alert tone="warning">{t("notConfigured")}</Alert>
      ) : !view.reachable ? (
        <Alert tone="danger">{t("unreachable")}</Alert>
      ) : view.stale ? (
        <Alert tone="danger">
          {view.lastAt ? t("staleSince", { at: formatDateTime(view.lastAt) }) : t("none")}
        </Alert>
      ) : (
        <Alert tone="success">{t("fresh")}</Alert>
      )}
      <Alert tone="info">{t("sealedHint")}</Alert>
      <DataTable
        tableId="admin-backups"
        label={t("title")}
        columns={columns}
        page={page}
        getRowId={(r) => r.key}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty") }}
      />
    </>
  );
}
