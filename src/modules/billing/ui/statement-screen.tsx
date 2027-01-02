"use client";

import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Download, Pencil } from "lucide-react";
import type { ActionResult } from "@/platform/action";
import { formatMonth, lastDayOfMonth, type UiLocale } from "@/platform/dates";
import {
  Alert,
  Badge,
  buttonVariants,
  Card,
  DataTable,
  type SortableColumn,
  DateText,
  DescriptionList,
  MoneyText,
  PageHeader,
  PdfFrame,
  StatusBadge,
  useRefreshWhile,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { periodLabel } from "../periods";
import type { StatementDetail, StatementLineView } from "../service/statements";
import { ApproveButton } from "./approve-button";
import { DiscardDraftsButton } from "./discard-drafts";
import { ChangeAmountButton, ResetAmountButton } from "./line-amount";
import { AddManualLineButton, RemoveManualLineButton } from "./manual-line";
import { CorrectButton, SplitButton } from "./period-actions";
import { plainTableDef } from "./table-defs";

type Version = StatementDetail["versions"][number];

/**
 * One statement of works (M2 phase 7): the current version's lines (a
 * service fee per elevator, then parts), totals, warnings and the version
 * history. Read only here; approval and corrections come in phases 8 and 9.
 */
export function StatementScreen({
  statement,
  clientName,
  clientHref,
  contractHref,
  milestone,
  approve,
  correct,
  split,
  addManual,
  removeManual,
  changeAmount,
  resetAmount,
  editHref,
  canSetFee = false,
  discard,
}: {
  statement: StatementDetail;
  clientName: string | null;
  clientHref: string | null;
  /** Null without register.read: the contract page would be a 404. */
  contractHref: string | null;
  /**
   * The sales contract milestone this statement bills (CRM revision 2 PR E),
   * with sales.contract.read: its label and the contract page.
   */
  milestone?: { label: string; href: string } | null;
  /** Present only with approve and generate permissions. */
  approve?: (values: unknown) => Promise<ActionResult<unknown>>;
  /** Present only with correct and generate permissions (M2 phase 9). */
  correct?: (values: unknown) => Promise<ActionResult<unknown>>;
  /** Present only with correct, approve and generate permissions (ADR-115). */
  split?: (values: unknown) => Promise<ActionResult<unknown>>;
  /** Present only with manual-line and generate permissions (M2 phase 9). */
  addManual?: (values: unknown) => Promise<ActionResult<unknown>>;
  removeManual?: (values: unknown) => Promise<ActionResult<unknown>>;
  /** Present only with manual-line and generate permissions (ADR-104). */
  changeAmount?: (values: unknown) => Promise<ActionResult<unknown>>;
  resetAmount?: (values: unknown) => Promise<ActionResult<unknown>>;
  /** The grid of acts at this one, where a draft is edited for approval (ADR-114). */
  editHref?: string;
  /** With register.fee.write: a new amount may also change the contract's fee. */
  canSetFee?: boolean;
  /** Present only with the generate permission (ADR-104). */
  discard?: (values: unknown) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("billing");
  const tn = useTranslations("nav");
  const locale = useLocale() as UiLocale;
  const [lineState, setLineState] = useTableUrlState(plainTableDef, "l");
  const [versionState, setVersionState] = useTableUrlState(plainTableDef, "v");
  const month = formatMonth(statement.month, locale);
  const c = statement.current;
  const contract = statement.contractNumber ?? "—";
  // Manual lines change the inputs of the current draft or approved version.
  const editable = !["cancelled", "superseded"].includes(c.status);
  // An approved statement takes a new amount through a correction, a milestone's is fixed.
  const isDraft = c.status === "draft" && !statement.milestoneId;
  // The worker makes the PDF a few seconds after approval; the page picks it up by itself.
  const pdfPending = !c.pdfFileId && c.status !== "draft" && c.status !== "cancelled";
  useRefreshWhile(pdfPending);
  const elevators = [
    ...new Map(
      statement.lines
        .filter((l) => l.kind === "service_fee" && l.elevatorId)
        .map((l) => [l.elevatorId!, { id: l.elevatorId!, code: l.elevatorCode ?? l.elevatorId! }]),
    ).values(),
  ];

  const lineColumns: SortableColumn<StatementLineView>[] = [
    {
      id: "no",
      header: "#",
      align: "end",
      sortValue: (l) => l.lineNo,
      cell: (l) => <span className="numeric">{l.lineNo}</span>,
    },
    {
      id: "description",
      header: t("statement.description"),
      card: "title",
      hideable: false,
      sortValue: (l) => l.description,
      cell: (l) => (
        <span className="flex items-start gap-2">
          <span className="flex flex-col">
            <span className="font-medium">
              {l.description}
              {l.kind === "manual" || l.computedBani !== null ? (
                <Badge tone="neutral" className="ms-2">
                  {t("manual.badge")}
                </Badge>
              ) : null}
            </span>
            {l.elevatorCode ? (
              <span className="text-secondary text-text-muted numeric">{l.elevatorCode}</span>
            ) : null}
            {l.months?.map((m) => (
              <span key={m.month} className="text-secondary text-text-muted numeric">
                {formatMonth(m.month, locale)}:{" "}
                {t("statement.daysOf", { days: m.billableDays, total: m.daysInMonth })} ·{" "}
                <MoneyText bani={m.netBani} />
              </span>
            ))}
          </span>
          {l.kind === "manual" && l.sourceId && removeManual && editable ? (
            <RemoveManualLineButton chargeId={l.sourceId} remove={removeManual} />
          ) : null}
        </span>
      ),
    },
    {
      id: "days",
      header: t("statement.days"),
      align: "end",
      nowrap: true,
      sortValue: (l) => l.billableDays,
      cell: (l) =>
        l.billableDays === null ? null : (
          <span className="numeric">
            {t("statement.daysOf", { days: l.billableDays, total: l.daysInMonth ?? 0 })}
            {l.idleDays ? (
              <Badge tone="idle" className="ms-2">
                {t("statement.idle", { days: l.idleDays })}
              </Badge>
            ) : null}
          </span>
        ),
    },
    {
      id: "quantity",
      header: t("statement.quantity"),
      align: "end",
      nowrap: true,
      sortValue: (l) => Number(l.quantity),
      cell: (l) => (
        <span className="numeric">
          {l.quantity} {l.unit}
        </span>
      ),
    },
    {
      id: "price",
      header: t("statement.unitPrice"),
      align: "end",
      nowrap: true,
      sortValue: (l) => l.unitPriceBani,
      cell: (l) => (
        <span className="inline-flex items-center justify-end gap-1">
          {isDraft && l.kind === "service_fee" && l.sourceId ? (
            <>
              {l.computedBani !== null && resetAmount ? (
                <ResetAmountButton statementId={statement.id} line={l} reset={resetAmount} />
              ) : null}
              {changeAmount ? (
                <ChangeAmountButton
                  statementId={statement.id}
                  line={l}
                  canSetFee={canSetFee}
                  quarterly={statement.quarterly}
                  change={changeAmount}
                />
              ) : null}
            </>
          ) : null}
          <span className="flex flex-col items-end">
            <MoneyText bani={l.unitPriceBani} />
            {l.computedBani !== null ? (
              <span className="text-secondary text-text-muted">
                {t("lineAmount.computed")} <MoneyText bani={l.computedBani} />
              </span>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      id: "net",
      header: t("statement.net"),
      align: "end",
      sortValue: (l) => l.netBani,
      cell: (l) => <MoneyText bani={l.netBani} />,
    },
    {
      id: "vat",
      header: t("statement.vat"),
      align: "end",
      nowrap: true,
      sortValue: (l) => l.vatBani,
      cell: (l) =>
        l.vatTreatment === "exempt" || l.vatTreatment === "zero" ? (
          <span className="text-text-muted">{t(`treatments.${l.vatTreatment}`)}</span>
        ) : l.vatTreatment === null ? (
          <Badge tone="danger">{t("warnings.NO_VAT_RULE")}</Badge>
        ) : (
          <MoneyText bani={l.vatBani} />
        ),
    },
    {
      id: "total",
      header: t("statement.total"),
      align: "end",
      card: "subtitle",
      sortValue: (l) => l.totalBani,
      cell: (l) => <MoneyText bani={l.totalBani} />,
    },
  ];

  const statusLabel = useStatusLabel();
  const versionColumns: SortableColumn<Version>[] = [
    {
      id: "version",
      header: t("statement.version"),
      card: "title",
      hideable: false,
      sortValue: (v) => v.versionNo,
      cell: (v) => <span className="numeric">v{v.versionNo}</span>,
    },
    {
      id: "status",
      header: t("review.status"),
      card: "badge",
      sortValue: (v) => statusLabel("statementVersion", v.status as "draft"),
      cell: (v) => <StatusBadge domain="statementVersion" status={v.status as "draft"} />,
    },
    {
      id: "total",
      header: t("statement.total"),
      align: "end",
      sortValue: (v) => v.totalBani,
      cell: (v) => <MoneyText bani={v.totalBani} />,
    },
    {
      id: "reason",
      header: t("statement.correctionReason"),
      sortValue: (v) => v.correctionReason,
      cell: (v) => v.correctionReason ?? "",
    },
    {
      id: "updated",
      header: t("statement.updatedAt"),
      nowrap: true,
      sortValue: (v) => v.approvedAt ?? v.updatedAt,
      cell: (v) => <DateText value={v.approvedAt ?? v.updatedAt} format="datetime" />,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("statement.title", {
          contract,
          month: periodLabel(statement.month, statement.quarterly, locale),
        })}
        description={[clientName, statement.address].filter(Boolean).join(" · ") || undefined}
        breadcrumbs={[
          { label: tn("groupBilling") },
          { label: t("periods.title"), href: "/billing/periods" },
          { label: month, href: `/billing/periods/${statement.month}` },
          { label: contract },
        ]}
        status={<StatusBadge domain="statementVersion" status={c.status as "draft"} />}
        actions={
          <>
            {c.pdfFileId ? (
              <a
                href={`/api/v1/files/${c.pdfFileId}`}
                className={buttonVariants({ variant: "secondary" })}
              >
                <Download aria-hidden />
                {t("statement.downloadPdf")}
              </a>
            ) : pdfPending ? (
              <span className="text-secondary text-text-muted">{t("statement.pdfPending")}</span>
            ) : null}
            {editHref ? (
              <Link href={editHref} className={buttonVariants({ variant: "secondary" })}>
                <Pencil aria-hidden />
                {t("statement.edit")}
              </Link>
            ) : null}
            {c.status === "draft" && approve && !statement.needsRegeneration ? (
              <ApproveButton
                month={statement.month}
                statementIds={[statement.id]}
                count={1}
                issueDate={lastDayOfMonth(statement.month)}
                approve={approve}
              />
            ) : null}
            {addManual && editable && elevators.length > 0 ? (
              <AddManualLineButton
                statementId={statement.id}
                elevators={elevators}
                add={addManual}
              />
            ) : null}
            {discard && isDraft ? (
              <DiscardDraftsButton
                month={statement.month}
                statementIds={[statement.id]}
                count={1}
                discard={discard}
              />
            ) : null}
            {split && c.status === "approved" && statement.severalAddresses ? (
              <SplitButton statementId={statement.id} split={split} />
            ) : null}
            {correct && !["draft", "cancelled", "superseded"].includes(c.status) ? (
              <CorrectButton statementId={statement.id} correct={correct} />
            ) : null}
          </>
        }
      />
      <div className="flex flex-col gap-section">
        {statement.replacedByAddress ? (
          <Alert tone="info" title={t("split.replaced")}>
            <Link
              href={`/billing/periods/${statement.month}`}
              className="text-primary hover:underline"
            >
              {t("split.toMonth", { month })}
            </Link>
          </Alert>
        ) : null}
        {statement.needsRegeneration ? (
          <Alert tone="warning" title={t("statement.needsRegeneration")} />
        ) : null}
        {statement.inputsStale ? <Alert tone="warning" title={t("statement.inputsStale")} /> : null}
        {c.warnings.length > 0 ? (
          <Alert tone="warning" title={t("statement.warningsTitle")}>
            <ul className="list-disc ps-5">
              {c.warnings.map((w) => (
                <li key={`${w.code}:${w.ref}`}>
                  {t.has(`warnings.${w.code}`) ? t(`warnings.${w.code}` as never) : w.code}
                  {w.ref ? <span className="text-text-muted numeric"> · {w.ref}</span> : null}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <Card title={t("statement.summary")}>
          <DescriptionList
            columns={3}
            items={[
              {
                label: t("review.client"),
                value:
                  clientHref && clientName ? (
                    <Link href={clientHref} className="text-primary hover:underline">
                      {clientName}
                    </Link>
                  ) : (
                    (clientName ?? "—")
                  ),
              },
              {
                label: t("review.contract"),
                value: contractHref ? (
                  <Link href={contractHref} className="text-primary hover:underline">
                    {contract}
                  </Link>
                ) : (
                  contract
                ),
              },
              ...(statement.address
                ? [{ label: t("review.address"), value: statement.address }]
                : []),
              ...(milestone
                ? [
                    {
                      label: t("statement.milestone"),
                      value: (
                        <Link href={milestone.href} className="text-primary hover:underline">
                          {milestone.label}
                        </Link>
                      ),
                    },
                  ]
                : []),
              { label: t("statement.number"), value: statement.number ?? t("statement.noNumber") },
              { label: t("statement.version"), value: `v${c.versionNo}` },
              { label: t("statement.net"), value: <MoneyText bani={c.netBani} /> },
              { label: t("statement.vat"), value: <MoneyText bani={c.vatBani} /> },
              {
                label: t("statement.total"),
                value: <MoneyText bani={c.totalBani} className="font-semibold" />,
              },
              {
                label: t("statement.issueDate"),
                value: c.issueDate ? <DateText value={c.issueDate} /> : "—",
              },
              {
                label: t("statement.dueDate"),
                value: c.dueDate ? <DateText value={c.dueDate} /> : "—",
              },
            ]}
          />
        </Card>

        {c.pdfFileId ? (
          <Card title={t("statement.preview")}>
            <PdfFrame
              key={c.pdfFileId}
              src={`/api/v1/files/${c.pdfFileId}?view=1`}
              title={statement.number ?? t("statement.preview")}
              openLabel={t("statement.openPdf")}
            />
          </Card>
        ) : null}

        <DataTable
          tableId="billing-statement-lines"
          label={t("statement.lines")}
          columns={lineColumns}
          rows={statement.lines}
          getRowId={(l) => l.id}
          state={lineState}
          onStateChange={setLineState}
          status="ready"
          empty={{ title: t("statement.noLines") }}
        />

        <Card title={t("statement.versions")} padding="none">
          <DataTable
            tableId="billing-statement-versions"
            label={t("statement.versions")}
            columns={versionColumns}
            rows={statement.versions}
            getRowId={(v) => v.id}
            state={versionState}
            onStateChange={setVersionState}
            status="ready"
          />
        </Card>
      </div>
    </>
  );
}
