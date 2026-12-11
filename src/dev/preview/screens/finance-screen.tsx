"use client";
import { CircleCheck, CircleDashed, Download, FileCheck, Send, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import {
  BarChart,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DateText,
  FilterBar,
  KpiCard,
  MoneyText,
  PageHeader,
  PermissionGate,
  StatusBadge,
  usePermissions,
  useTableUrlState,
  useToast,
  type DataTableColumn,
} from "@/ui";
import { countQuery } from "../data-source";
import {
  idlePeriods,
  monthlyFinance,
  statements,
  statementSpec,
  statementTableDef,
  type PreviewStatement,
} from "../fixtures";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";
import { usePreviewQuery } from "../use-preview-query";

export { previewMarker };

const CURRENT = "2026-11";

export function useMonthLabel() {
  const t = useTranslations("preview.months");
  return (ym: string) => t(ym.slice(5));
}

export function FinanceScreen() {
  const t = useTranslations("preview.finance");
  const tc = useTranslations("preview.common");
  const tsv = useTranslations("status.statementVersion");
  const tp = useTranslations("status.payment");
  const month = useMonthLabel();
  const permissions = usePermissions();
  const toast = useToast();
  const [state, setState] = useTableUrlState(statementTableDef);
  const { status, page, error, retry } = usePreviewQuery(statements, state, statementSpec);
  const [uploadIds, setUploadIds] = useState<string[] | null>(null);

  const current = statements.filter((s) => s.period === CURRENT);
  const billed = current.reduce((a, s) => a + s.totalBani, 0);
  const collected = current.reduce((a, s) => a + s.paidBani, 0);
  const outstanding = statements.reduce((a, s) => a + s.totalBani - s.paidBani, 0);
  const overdue = statements
    .filter((s) => s.payment === "overdue")
    .reduce((a, s) => a + s.totalBani - s.paidBani, 0);
  const toApprove = current.filter((s) => s.status === "draft" || s.status === "approved").length;
  const rejected = current.filter((s) => s.status === "rejected").length;
  const idleOpen = idlePeriods.filter((p) => p.status === "reported").length;

  const columns: DataTableColumn<PreviewStatement>[] = [
    {
      id: "number",
      nowrap: true,
      header: t("number"),
      sortable: true,
      card: "title",
      hideable: false,
      cell: (s) => <span className="font-medium numeric">{s.number}</span>,
    },
    {
      id: "client",
      header: t("client"),
      sortable: true,
      card: "subtitle",
      cell: (s) => (
        <Link
          href={screenHref(`clients/${s.clientId}`)}
          className="block max-w-72 truncate hover:text-primary hover:underline"
          title={s.clientName}
        >
          {s.clientName}
        </Link>
      ),
    },
    {
      id: "period",
      nowrap: true,
      defaultHidden: true,
      header: t("period"),
      cell: (s) => <span className="numeric">{month(s.period)}</span>,
    },
    {
      id: "net",
      header: t("net"),
      align: "end",
      cell: (s) => <MoneyText bani={s.netBani} />,
      defaultHidden: true,
    },
    {
      id: "vat",
      header: t("vat"),
      align: "end",
      cell: (s) => <MoneyText bani={s.vatBani} />,
      defaultHidden: true,
    },
    {
      id: "total",
      header: t("total"),
      sortable: true,
      align: "end",
      cell: (s) => <MoneyText bani={s.totalBani} />,
    },
    {
      id: "outstanding",
      header: t("outstanding"),
      sortable: true,
      align: "end",
      card: "meta",
      cell: (s) =>
        s.totalBani - s.paidBani === 0 ? (
          <span className="text-text-subtle">—</span>
        ) : (
          <MoneyText bani={s.totalBani - s.paidBani} />
        ),
    },
    {
      id: "status",
      nowrap: true,
      header: t("status"),
      card: "badge",
      cell: (s) => <StatusBadge domain="statementVersion" status={s.status} />,
    },
    {
      id: "efactura",
      nowrap: true,
      header: "e-Factura",
      cell: (s) => <StatusBadge domain="efactura" status={s.efactura} />,
    },
    {
      id: "payment",
      nowrap: true,
      header: t("payment"),
      card: "badge",
      cell: (s) => <StatusBadge domain="payment" status={s.payment} />,
    },
    {
      id: "due",
      nowrap: true,
      header: t("dueDate"),
      sortable: true,
      cell: (s) => <DateText value={s.dueDate} />,
    },
  ];

  const checklist = [
    { ok: idleOpen === 0, label: t("checkIdle", { n: idleOpen }), href: screenHref("servicing") },
    { ok: toApprove === 0, label: t("checkApprove", { n: toApprove }) },
    { ok: rejected === 0, label: t("checkRejected", { n: rejected }) },
    { ok: false, label: t("checkBank") },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tc("operations") }, { label: t("title") }]}
        status={<StatusBadge domain="period" status="review" size="md" />}
        meta={<span>{t("periodLabel", { period: month(CURRENT) })}</span>}
        actions={
          <>
            <PermissionGate permissions={permissions} permission="billing.export">
              <Button variant="secondary" iconLeft={<Download />}>
                {t("exportXlsx")}
              </Button>
            </PermissionGate>
            <PermissionGate permissions={permissions} permission="billing.statement.generate">
              <Button iconLeft={<FileCheck />}>{t("generate")}</Button>
            </PermissionGate>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <KpiCard
          label={t("kpiBilled", { period: month(CURRENT) })}
          value={<MoneyText bani={billed} />}
          hint={t("statementsCount", { n: current.length })}
          delta={{ text: "+2,1 %", direction: "up", good: true }}
        />
        <KpiCard
          label={t("kpiCollected")}
          value={<MoneyText bani={collected} />}
          hint={t("ofBilled", { pct: Math.round((collected / billed) * 100) })}
        />
        <KpiCard
          label={t("kpiOutstanding")}
          value={<MoneyText bani={outstanding} />}
          hint={t("allPeriods")}
        />
        <KpiCard
          label={t("kpiOverdue")}
          value={<MoneyText bani={overdue} toneNegative={false} />}
          hint={t("overdueHint")}
          delta={{ text: "+4,8 %", direction: "up", good: false }}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={t("chartTitle")} description={t("chartDescription")} className="xl:col-span-2">
          <BarChart
            label={t("chartTitle")}
            data={monthlyFinance.map((m) => ({
              month: month(m.month),
              billed: m.billed,
              collected: m.collected,
            }))}
            categoryKey="month"
            series={[
              { key: "billed", label: t("billed") },
              { key: "collected", label: t("collected") },
            ]}
            format="money"
            height={260}
          />
        </Card>
        <Card
          title={t("closeTitle", { period: month(CURRENT) })}
          description={t("closeDescription")}
        >
          <ul className="flex flex-col gap-3">
            {checklist.map((c, i) => (
              <li key={i} className="flex items-start gap-2.5 text-body">
                {c.ok ? (
                  <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                ) : i === 3 ? (
                  <CircleDashed
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-text-subtle"
                  />
                ) : (
                  <TriangleAlert
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-warning"
                  />
                )}
                {c.href ? (
                  <Link href={c.href} className="text-text hover:text-primary hover:underline">
                    {c.label}
                  </Link>
                ) : (
                  <span className="text-text">{c.label}</span>
                )}
              </li>
            ))}
          </ul>
          <PermissionGate permissions={permissions} permission="billing.period.close">
            <Button className="mt-5 w-full" variant="secondary" disabled>
              {t("closePeriod")}
            </Button>
          </PermissionGate>
        </Card>
      </div>

      <DataTable
        tableId="preview-statements"
        label={t("statements")}
        columns={columns}
        page={page}
        getRowId={(s) => s.id}
        state={state}
        onStateChange={setState}
        status={status}
        error={error}
        onRetry={retry}
        summary={tc("totalRows", { count: countQuery(statements, state, statementSpec) })}
        bulkActions={[
          {
            id: "approve",
            label: t("approve"),
            icon: <FileCheck />,
            permission: "billing.statement.approve",
            onRun: (ids) =>
              toast.add({ tone: "success", title: t("approved", { count: ids.length }) }),
          },
          {
            id: "upload",
            label: t("upload"),
            icon: <Send />,
            permission: "billing.efactura.upload",
            onRun: (ids) => setUploadIds(ids),
          },
          {
            id: "export",
            label: tc("exportSelected"),
            icon: <Download />,
            permission: "billing.export",
            onRun: () => undefined,
          },
        ]}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("search")}
            filters={[
              {
                id: "period",
                label: t("period"),
                kind: "single",
                options: ["2026-11", "2026-10", "2026-09", "2026-08", "2026-07"].map((p) => ({
                  value: p,
                  label: month(p),
                })),
              },
              {
                id: "status",
                label: t("status"),
                kind: "multi",
                options: (
                  ["draft", "approved", "uploaded", "signed", "delivered", "rejected"] as const
                ).map((s) => ({ value: s, label: tsv(s) })),
              },
              {
                id: "payment",
                label: t("payment"),
                kind: "multi",
                options: (["unpaid", "partial", "paid", "overdue"] as const).map((s) => ({
                  value: s,
                  label: tp(s),
                })),
              },
            ]}
          />
        }
      />

      <ConfirmDialog
        open={uploadIds !== null}
        onOpenChange={(o) => !o && setUploadIds(null)}
        title={t("uploadTitle", { count: uploadIds?.length ?? 0 })}
        description={t("uploadDescription")}
        confirmLabel={t("upload")}
        onConfirm={async () => {
          await new Promise((r) => setTimeout(r, 600));
          toast.add({
            tone: "success",
            title: t("uploadQueued", { count: uploadIds?.length ?? 0 }),
            description: t("uploadQueuedHint"),
          });
        }}
      />
    </>
  );
}
