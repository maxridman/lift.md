"use client";

import { Download, FileUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { formatDateTime } from "@/platform/dates";
import {
  announceSaved,
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  PageHeader,
  Spinner,
  StatusBadge,
  type StatusOf,
  useProblem,
  useTableUrlState,
  useRefreshWhile,
  useToast,
  withFilter,
  SortTh,
  useRowSort,
} from "@/ui";

import type { RowError, SheetKey } from "../engine/import-template";
import { SHEET_ORDER } from "../engine/import-template";
import { importRowTableDef } from "./table-defs";

type Outcome = "create" | "update" | "unchanged" | "error";

/** Serializable import batch handed from the server page. */
export interface ImportDetailView {
  id: string;
  status: StatusOf<"importBatch">;
  createdAt: string;
  committedAt: string | null;
  errorCount: number | null;
  failureCode: string | null;
  summary: Partial<Record<SheetKey, Partial<Record<Outcome, number>>>>;
}

export interface ImportRowView {
  sheet: SheetKey;
  rowNo: number;
  key: string | null;
  outcome: string;
  errors: RowError[];
}

const WORKING = new Set(["queued", "parsing", "committing"]);

const FAILURES = new Set([
  "file_unreadable",
  "validate_failed",
  "too_many_rows",
  "no_known_sheets",
  "changed_since_validation",
  "forbidden",
  "user_inactive",
  "commit_failed",
]);
const ROW_ERRORS = new Set([
  "required",
  "invalid",
  "too_long",
  "idno",
  "email",
  "phone",
  "integer",
  "coordinate",
  "outside_moldova",
  "date",
  "month",
  "money",
  "until_before_from",
  "column_missing",
  "column_duplicate",
  "duplicate_key",
  "unknown_ref",
  "parent_row_invalid",
  "archived",
  "change_in_app",
  "idno_taken",
  "contract_terminated",
  "outside_contract",
  "outside_coverage",
  "coverage_overlap",
  "bic",
]);

const OUTCOME_TONE = {
  create: "success",
  update: "info",
  unchanged: "neutral",
  error: "danger",
  warning: "warning",
} as const;

export function ImportDetailScreen({
  batch,
  rows,
  canCommit,
  commitAction,
}: {
  batch: ImportDetailView;
  rows: { items: ImportRowView[]; nextCursor: string | null };
  canCommit: boolean;
  commitAction: (raw: { batchId: string }) => Promise<ActionResult<void>>;
}) {
  const t = useTranslations("register.import");
  const tn = useTranslations("nav");
  const router = useRouter();
  const report = useProblem();
  const toast = useToast();
  const [state, setState, pending] = useTableUrlState(importRowTableDef);
  const [confirming, setConfirming] = useState(false);
  const working = WORKING.has(batch.status);

  const slow = useRefreshWhile(working);

  const total = (o: Outcome) => SHEET_ORDER.reduce((n, s) => n + (batch.summary[s]?.[o] ?? 0), 0);
  const ready = batch.status === "validated" && (batch.errorCount ?? 0) === 0;
  const done = batch.status === "committed";

  const sheetLabel = (s: SheetKey) => t(`sheets.${s}`);
  const problem = (e: RowError) =>
    ROW_ERRORS.has(e.code)
      ? t(`rowErrors.${e.code}` as never)
      : t("rowErrors.other", { code: e.code });

  const columns: DataTableColumn<ImportRowView>[] = [
    {
      id: "sheet",
      header: t("sheet"),
      sortable: true,
      card: "subtitle",
      hideable: false,
      cell: (r) => sheetLabel(r.sheet),
    },
    {
      id: "row",
      header: t("row"),
      sortable: true,
      align: "end",
      cell: (r) => <span className="numeric">{r.rowNo}</span>,
    },
    {
      id: "key",
      header: t("key"),
      sortable: true,
      card: "title",
      cell: (r) => <span className="font-mono">{r.key ?? "—"}</span>,
    },
    {
      id: "outcome",
      header: t("outcome"),
      sortable: true,
      card: "badge",
      cell: (r) => (
        <Badge tone={OUTCOME_TONE[r.outcome as keyof typeof OUTCOME_TONE] ?? "neutral"}>
          {r.outcome in OUTCOME_TONE && r.outcome !== "warning"
            ? t(r.outcome as Outcome)
            : r.outcome}
        </Badge>
      ),
    },
    {
      id: "problems",
      header: t("problem"),
      sortable: true,
      cell: (r) =>
        r.errors.length ? (
          <ul className="flex flex-col gap-0.5">
            {r.errors.map((e) => (
              <li key={`${e.field}:${e.code}`}>
                <span className="font-mono text-text-muted">{e.field}</span>: {problem(e)}
              </li>
            ))}
          </ul>
        ) : (
          "—"
        ),
    },
  ];

  const commit = async () => {
    const result = await commitAction({ batchId: batch.id });
    if (!result.ok) {
      report(result.problem);
      return;
    }
    announceSaved();
    toast.add({ tone: "success", title: t("commitQueued") });
    router.refresh();
  };

  const failure = batch.failureCode
    ? FAILURES.has(batch.failureCode)
      ? t(`failure.${batch.failureCode}` as never)
      : t("failure.other", { code: batch.failureCode })
    : null;

  return (
    <>
      <PageHeader
        title={t("detailTitle", { date: formatDateTime(batch.createdAt) })}
        breadcrumbs={[
          { label: tn("groupRegister") },
          { label: t("back"), href: "/register/import" },
          { label: formatDateTime(batch.createdAt) },
        ]}
        status={<StatusBadge domain="importBatch" status={batch.status} />}
        actions={
          <>
            <a
              href={`/api/v1/imports/${batch.id}/file`}
              className={buttonVariants({ variant: "secondary" })}
              download
            >
              <Download aria-hidden="true" />
              {t("original")}
            </a>
            {canCommit && !done ? (
              <Button
                data-guide="import.commit"
                iconLeft={<FileUp />}
                disabled={!ready}
                onClick={() => setConfirming(true)}
              >
                {t("commit")}
              </Button>
            ) : null}
          </>
        }
      />
      {working && slow ? <Alert tone="warning" title={t("slow")} /> : null}
      {working && !slow ? (
        <Alert
          tone="info"
          title={batch.status === "committing" ? t("committingNow") : t("working")}
        >
          <Spinner />
        </Alert>
      ) : null}
      {failure ? (
        <Alert tone={batch.status === "failed" ? "danger" : "warning"} title={failure} />
      ) : null}
      {done && batch.committedAt ? (
        <Alert
          tone="success"
          title={t("committedNote", { date: formatDateTime(batch.committedAt) })}
        />
      ) : null}
      {!working && batch.status !== "failed" ? (
        <Card title={done ? t("summaryDone") : t("summary")} padding="none">
          <Summary summary={batch.summary} />
        </Card>
      ) : null}
      {!working && batch.status !== "failed" ? (
        <DataTable
          tableId="register-import-rows"
          label={t("errorsTitle")}
          columns={columns}
          page={rows}
          singleSort
          getRowId={(r) => `${r.sheet}:${r.rowNo}`}
          state={state}
          onStateChange={setState}
          status={pending ? "loading" : "ready"}
          empty={{
            title: t("noErrors"),
            description: ready && canCommit ? t("commitHint") : false,
          }}
          toolbar={
            <div className="flex gap-2">
              {(["errors", "all"] as const).map((only) => {
                const active = (state.filters.only ?? "errors") === only;
                return (
                  <Button
                    key={only}
                    size="sm"
                    variant={active ? "primary" : "secondary"}
                    aria-pressed={active}
                    onClick={() =>
                      setState(withFilter(state, "only", only === "errors" ? undefined : "all"))
                    }
                  >
                    {only === "errors" ? t("onlyErrors") : t("allRows")}
                  </Button>
                );
              })}
            </div>
          }
        />
      ) : null}
      <ConfirmDialog
        guideId="import.commit-yes"
        open={confirming}
        onOpenChange={setConfirming}
        title={t("commitTitle")}
        description={t("commitBody", { create: total("create"), update: total("update") })}
        confirmLabel={t("commitConfirm")}
        onConfirm={commit}
      />
    </>
  );
}

const OUTCOMES = ["create", "update", "unchanged", "error"] as const;

/** What the file changes, a row per sheet. */
function Summary({ summary }: { summary: ImportDetailView["summary"] }) {
  const t = useTranslations("register.import");
  const count = (o: Outcome) => (s: SheetKey) => summary[s]?.[o] ?? 0;
  const { rows, by } = useRowSort(SHEET_ORDER, {
    sheet: (s) => t(`sheets.${s}`),
    create: count("create"),
    update: count("update"),
    unchanged: count("unchanged"),
    error: count("error"),
  });
  return (
    <table className="w-full text-left text-body">
      <thead>
        <tr className="border-b border-border text-label text-text-muted">
          <SortTh {...by("sheet")} className="px-4 py-2 font-medium">
            {t("sheet")}
          </SortTh>
          {OUTCOMES.map((o) => (
            <SortTh key={o} {...by(o)} align="end" className="px-4 py-2 font-medium">
              {t(o)}
            </SortTh>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s} className="border-b border-border last:border-0">
            <td className="px-4 py-2">{t(`sheets.${s}`)}</td>
            {OUTCOMES.map((o) => (
              <td key={o} className="px-4 py-2 text-right numeric">
                {summary[s]?.[o] ?? 0}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
