"use client";

import { FileUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";

import { useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { formatDate, formatDateTime } from "@/platform/dates";
import {
  announceSaved,
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  MoneyText,
  PageHeader,
  Spinner,
  StatusBadge,
  type StatusOf,
  useProblem,
  useRefreshWhile,
  useTableUrlState,
  useToast,
  withFilter,
  SortTh,
  useRowSort,
} from "@/ui";

import { signedBani } from "./signed-bani";

import type { ImportPreview } from "../service/imports";
import { groupIban } from "./accounts-screen";

/** One import with its preview (serializable; money as strings). */
export interface BankImportDetailView {
  id: string;
  status: StatusOf<"bankImport">;
  createdAt: string;
  committedAt: string | null;
  accountLabel: string | null;
  accountIban: string | null;
  statementFrom: string | null;
  statementTo: string | null;
  creditTotalBani: string | null;
  debitTotalBani: string | null;
  creditCount: number | null;
  debitCount: number | null;
  newCount: number | null;
  duplicateCount: number | null;
  errorCode: string | null;
  errorDetail: { row?: number; field?: string } | null;
  preview: ImportPreview | null;
}

type Line = ImportPreview["lines"][number] & { n: number };

const WORKING = new Set(["queued", "parsing", "committing"]);
const FAILURES = new Set([
  "unknown_bank_account",
  "bank_account_archived",
  "unsupported_format",
  "statement_too_large",
  "statement_empty",
  "statement_invalid",
  "statement_mixed_accounts",
  "statement_duplicate_line",
  "user_inactive",
  "forbidden",
  "ingest_failed",
  "commit_failed",
]);

const linesDef = defineTableState({
  defaultSort: [],
  filters: { only: "single" },
  pageSizes: [100, 500],
  defaultPageSize: 100,
});

/**
 * One statement import (M3 phase 4): the check's outcome, totals per day to
 * compare with the bank, the lines (new ones first in mind) and the commit.
 * Refreshes itself while the worker is busy.
 */
export function BankImportDetailScreen({
  imp,
  canImport,
  commitAction,
}: {
  imp: BankImportDetailView;
  canImport: boolean;
  commitAction: (raw: { importId: string }) => Promise<ActionResult<void>>;
}) {
  const t = useTranslations("bank.imports");
  const tn = useTranslations("nav");
  const router = useRouter();
  const report = useProblem();
  const toast = useToast();
  const [state, setState] = useTableUrlState(linesDef);
  const [confirming, setConfirming] = useState(false);
  const working = WORKING.has(imp.status);
  const slow = useRefreshWhile(working);
  const ready = imp.status === "parsed" && (imp.newCount ?? 0) > 0;
  const done = imp.status === "committed";
  const onlyNew = state.filters.only !== "all";

  const lines = useMemo<Line[]>(
    () => (imp.preview?.lines ?? []).map((l, i) => ({ ...l, n: i + 1 })),
    [imp.preview],
  );
  const shown = useMemo(
    () => (onlyNew && !done ? lines.filter((l) => !l.duplicate) : lines),
    [lines, onlyNew, done],
  );

  const title =
    imp.statementFrom && imp.statementTo
      ? t("detailTitle", { from: formatDate(imp.statementFrom), to: formatDate(imp.statementTo) })
      : t("detailPending", { date: formatDateTime(imp.createdAt) });

  const failureKey = imp.errorCode && FAILURES.has(imp.errorCode) ? imp.errorCode : null;
  const where = { row: imp.errorDetail?.row ?? "?", field: imp.errorDetail?.field ?? "?" };
  const failure =
    imp.status !== "failed" || !imp.errorCode
      ? null
      : failureKey
        ? t(`failure.${failureKey}` as "failure.statement_invalid", where)
        : t("failure.other", { code: imp.errorCode });

  const commit = async () => {
    const result = await commitAction({ importId: imp.id });
    if (!result.ok) {
      report(result.problem);
      return;
    }
    announceSaved();
    toast.add({ tone: "success", title: t("commitQueued") });
    router.refresh();
  };

  const columns: SortableColumn<Line>[] = [
    {
      id: "n",
      header: "#",
      align: "end",
      sortValue: (l) => l.n,
      cell: (l) => <span className="text-text-muted numeric">{l.n}</span>,
    },
    {
      id: "date",
      header: t("date"),
      card: "subtitle",
      sortValue: (l) => l.bookingDate,
      cell: (l) => <DateText value={l.bookingDate} />,
    },
    {
      id: "counterparty",
      header: t("counterparty"),
      card: "title",
      hideable: false,
      sortValue: (l) => l.counterpartyName,
      cell: (l) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate">{l.counterpartyName ?? "—"}</span>
          {l.counterpartyIban ? (
            <span className="font-mono text-label text-text-muted">
              {groupIban(l.counterpartyIban)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: "purpose",
      header: t("purpose"),
      sortValue: (l) => l.purpose,
      cell: (l) => <span className="line-clamp-2 text-label">{l.purpose ?? "—"}</span>,
    },
    {
      id: "amount",
      header: t("amount"),
      align: "end",
      sortValue: (l) => signedBani(l),
      cell: (l) => (
        <span className="flex flex-col items-end">
          <MoneyText bani={BigInt(l.amountBani)} />
          <span className="text-label text-text-muted">
            {l.direction === "credit" ? t("credit") : t("debit")}
          </span>
        </span>
      ),
    },
    {
      id: "state",
      header: t("newLines"),
      card: "badge",
      sortValue: (l) => t(l.duplicate ? "duplicateBadge" : "newBadge"),
      cell: (l) =>
        l.duplicate ? (
          <Badge tone="neutral">{t("duplicateBadge")}</Badge>
        ) : (
          <Badge tone={done ? "success" : "info"}>{t("newBadge")}</Badge>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={title}
        description={
          imp.accountLabel && imp.accountIban
            ? `${imp.accountLabel} · ${groupIban(imp.accountIban)}`
            : undefined
        }
        breadcrumbs={[
          { label: tn("groupBank") },
          { label: t("back"), href: "/bank/imports" },
          { label: formatDateTime(imp.createdAt) },
        ]}
        status={<StatusBadge domain="bankImport" status={imp.status} />}
        actions={
          canImport && !done && imp.status !== "failed" ? (
            <Button
              iconLeft={<FileUp />}
              disabled={!ready}
              onClick={() => setConfirming(true)}
              data-guide="bank.import"
            >
              {t("commit")}
            </Button>
          ) : null
        }
      />
      {working && slow ? <Alert tone="warning" title={t("slow")} /> : null}
      {working && !slow ? (
        <Alert tone="info" title={imp.status === "committing" ? t("committingNow") : t("working")}>
          <Spinner />
        </Alert>
      ) : null}
      {failure ? <Alert tone="danger" title={failure} /> : null}
      {done && imp.committedAt ? (
        <Alert
          tone="success"
          title={t("committedNote", {
            date: formatDateTime(imp.committedAt),
            count: imp.newCount ?? 0,
          })}
        />
      ) : null}
      {imp.status === "parsed" && (imp.newCount ?? 0) === 0 ? (
        <Alert tone="info" title={t("nothingNew")} />
      ) : null}
      {imp.preview?.warnings.length ? (
        <Alert tone="warning" title={t("warnings")}>
          <ul className="list-disc pl-5">
            {imp.preview.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {imp.preview ? (
        <Card
          title={t("totalsTitle")}
          description={t("totalsHint")}
          padding="none"
          data-guide="bank.totals"
        >
          <DayTotals days={imp.preview.days}>
            <tr className="font-medium">
              <td className="px-4 py-2">{t("total")}</td>
              <td className="px-4 py-2 text-right numeric">
                {(imp.creditCount ?? 0) + (imp.debitCount ?? 0)}
              </td>
              <td className="px-4 py-2 text-right">
                <MoneyText bani={BigInt(imp.creditTotalBani ?? "0")} />
              </td>
              <td className="px-4 py-2 text-right">
                <MoneyText bani={BigInt(imp.debitTotalBani ?? "0")} />
              </td>
            </tr>
          </DayTotals>
        </Card>
      ) : null}
      {imp.preview ? (
        <DataTable
          tableId="bank-import-lines"
          label={t("linesTitle")}
          columns={columns}
          rows={shown}
          getRowId={(l) => String(l.n)}
          state={state}
          onStateChange={setState}
          status="ready"
          empty={{ title: t("nothingNew") }}
          toolbar={
            done ? undefined : (
              <div className="flex gap-2">
                {(["new", "all"] as const).map((only) => {
                  const active = (state.filters.only ?? "new") === only;
                  return (
                    <Button
                      key={only}
                      size="sm"
                      variant={active ? "primary" : "secondary"}
                      aria-pressed={active}
                      onClick={() =>
                        setState(withFilter(state, "only", only === "new" ? undefined : "all"))
                      }
                    >
                      {only === "new" ? t("onlyNew") : t("allLines")}
                    </Button>
                  );
                })}
              </div>
            )
          }
        />
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("commitTitle")}
        description={t("commitBody", {
          count: imp.newCount ?? 0,
          duplicates: imp.duplicateCount ?? 0,
        })}
        confirmLabel={t("commitConfirm")}
        guideId="bank.import-yes"
        onConfirm={commit}
      />
    </>
  );
}

type PreviewDay = ImportPreview["days"][number];

/** Each day's operations; the total (`children`) stays last however they are sorted. */
function DayTotals({ days, children }: { days: readonly PreviewDay[]; children: ReactNode }) {
  const t = useTranslations("bank.imports");
  const { rows, by } = useRowSort(days, {
    day: (d) => d.day,
    count: (d) => d.count,
    credits: (d) => BigInt(d.creditBani),
    debits: (d) => BigInt(d.debitBani),
  });
  return (
    <table className="w-full text-left text-body">
      <thead>
        <tr className="border-b border-border text-label text-text-muted">
          <SortTh {...by("day")} className="px-4 py-2 font-medium">
            {t("day")}
          </SortTh>
          <SortTh {...by("count")} align="end" className="px-4 py-2 font-medium">
            {t("count")}
          </SortTh>
          <SortTh {...by("credits")} align="end" className="px-4 py-2 font-medium">
            {t("credits")}
          </SortTh>
          <SortTh {...by("debits")} align="end" className="px-4 py-2 font-medium">
            {t("debits")}
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d.day} className="border-b border-border">
            <td className="px-4 py-2">
              <DateText value={d.day} />
            </td>
            <td className="px-4 py-2 text-right numeric">{d.count}</td>
            <td className="px-4 py-2 text-right">
              <MoneyText bani={BigInt(d.creditBani)} />
            </td>
            <td className="px-4 py-2 text-right">
              <MoneyText bani={BigInt(d.debitBani)} />
            </td>
          </tr>
        ))}
        {children}
      </tbody>
    </table>
  );
}
