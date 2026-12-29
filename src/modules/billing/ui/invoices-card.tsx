"use client";

import { Download, FileCheck, Send, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  MoneyText,
  StatusBadge,
  useActionRunner,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { canExport, canSend } from "../efactura/outgoing";
import type { InvoiceView, MonthInvoices } from "../service/invoices";
import { plainTableDef } from "./table-defs";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type Confirm = { kind: "issue" | "send" | "export"; count: number; ids: string[] };

const DIALOG = { issue: "issue", send: "send", export: "markExported" } as const;

/**
 * The month's invoices (M2 phase 10, ADR-054): issue the drafts, then send
 * them to e-Factura through the worker or download the XML for a manual
 * import and mark them exported. Buttons follow the permissions the page
 * passes; every service checks again.
 */
export function InvoicesCard({
  month,
  data,
  closed,
  issue,
  send,
  markExported,
  exportHref,
  settingsHref,
}: {
  month: string;
  data: MonthInvoices;
  closed: boolean;
  issue?: Action;
  send?: Action;
  markExported?: Action;
  /** The XML download, with billing.export. */
  exportHref?: string;
  /** The API user page, with admin.integrations.manage. */
  settingsHref?: string;
}) {
  const t = useTranslations("billing.invoices");
  const tv = useTranslations("billing.efactura");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(plainTableDef, "i");
  // The dialog keeps what it was opened with: a refresh can't change the ids it sends.
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [open, setOpen] = useState(false);
  const ask = (next: Confirm) => {
    setConfirm(next);
    setOpen(true);
  };

  const drafts = data.invoices.filter((i) => i.status === "draft").length;
  const sendable = data.invoices.filter((i) => canSend(i) && i.problems.length === 0);
  const exportable = data.invoices.filter((i) => canExport(i) && i.problems.length === 0);
  const blocked = data.invoices.filter((i) => canSend(i) && i.problems.length > 0).length;
  const fake = data.sending.mode === "fake";

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<InvoiceView>[] = [
    {
      id: "client",
      header: t("client"),
      card: "title",
      hideable: false,
      sortValue: (i) => i.clientName,
      cell: (i) => <span className="font-medium">{i.clientName ?? "—"}</span>,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (i) => statusLabel("statementVersion", i.status as "draft"),
      cell: (i) => <StatusBadge domain="statementVersion" status={i.status as "draft"} />,
    },
    {
      id: "efactura",
      header: t("efactura"),
      sortValue: (i) => (i.submission ? statusLabel("efactura", i.submission.state) : null),
      cell: (i) =>
        i.submission ? (
          <span className="flex flex-wrap items-center gap-1">
            <StatusBadge domain="efactura" status={i.submission.state} />
            {i.submission.seria ? (
              <span className="numeric">
                {i.submission.seria} {i.submission.number}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="text-text-subtle">—</span>
        ),
    },
    {
      id: "total",
      header: t("total"),
      align: "end",
      sortValue: (i) => i.totalBani,
      cell: (i) => <MoneyText bani={i.totalBani} />,
    },
    {
      id: "problems",
      header: t("problems"),
      sortValue: (i) => i.problems.length + (i.submission?.lastError ? 1 : 0),
      cell: (i) => (
        <span className="flex flex-wrap gap-1">
          {i.problems.map((p) => (
            <Badge key={p} tone="danger">
              {t.has(`problem.${p}`) ? t(`problem.${p}` as never) : p}
            </Badge>
          ))}
          {i.submission?.postedUnconfirmed && i.submission.state === "failed" ? (
            <Badge tone="warning">{t("unconfirmed")}</Badge>
          ) : null}
          {i.submission?.lastError ? (
            <span className="text-sm text-text-subtle">{i.submission.lastError}</span>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <Card
      title={t("title")}
      actions={
        closed ? null : (
          <span className="flex flex-wrap gap-2">
            {issue && drafts > 0 ? (
              <Button
                data-guide="invoices.issue"
                size="sm"
                iconLeft={<FileCheck />}
                onClick={() => ask({ kind: "issue", count: drafts, ids: [] })}
              >
                {t("issue", { count: drafts })}
              </Button>
            ) : null}
            {send && data.sending.configured && sendable.length > 0 ? (
              <Button
                data-guide="invoices.send"
                size="sm"
                variant="secondary"
                iconLeft={<Upload />}
                onClick={() =>
                  ask({ kind: "send", count: sendable.length, ids: sendable.map((i) => i.id) })
                }
              >
                {t("send", { count: sendable.length })}
              </Button>
            ) : null}
            {exportHref && exportable.length > 0 ? (
              <a
                href={exportHref}
                download
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                <Download aria-hidden className="size-4" />
                {t("download")}
              </a>
            ) : null}
            {markExported && exportable.length > 0 ? (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<Send />}
                onClick={() =>
                  ask({
                    kind: "export",
                    count: exportable.length,
                    ids: exportable.map((i) => i.id),
                  })
                }
              >
                {t("markExported")}
              </Button>
            ) : null}
          </span>
        )
      }
    >
      <div className="flex flex-col gap-3">
        {fake ? <Alert tone="warning" title={tv("fakeMode")} /> : null}
        {!fake && !data.sending.configured && send ? (
          <Alert
            tone="info"
            title={tv("notConfigured")}
            action={
              settingsHref ? (
                <Link
                  href={settingsHref}
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                >
                  {tv("openSettings")}
                </Link>
              ) : undefined
            }
          />
        ) : null}
        {blocked > 0 ? (
          <Alert tone="warning" title={t("blocked", { count: blocked })}>
            {t("blockedHint")}
          </Alert>
        ) : null}
        <DataTable
          tableId="billing-invoices"
          label={t("title")}
          columns={columns}
          rows={data.invoices}
          getRowId={(i) => i.id}
          state={state}
          onStateChange={setState}
          status="ready"
          empty={{ title: t("empty"), description: t("emptyHint") }}
        />
      </div>
      {confirm ? (
        <ConfirmDialog
          guideId="invoices.yes"
          open={open}
          onOpenChange={setOpen}
          title={t(`${DIALOG[confirm.kind]}Title`, { count: confirm.count })}
          description={t(`${DIALOG[confirm.kind]}Description`)}
          confirmLabel={t("confirm")}
          onConfirm={async () => {
            const { kind, ids } = confirm;
            if (kind === "issue" && issue) await run(() => issue({ month }), t("issued"));
            if (kind === "send" && send) {
              await run(() => send({ month, invoiceIds: ids }), t("sent"));
            }
            if (kind === "export" && markExported) {
              await run(() => markExported({ month, invoiceIds: ids }), t("exported"));
            }
          }}
        />
      ) : null}
    </Card>
  );
}
