"use client";

import { Download, RefreshCw, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { formatMonth, lastDayOfMonth, type UiLocale } from "@/platform/dates";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  DataTable,
  type SortableColumn,
  DateText,
  FilterBar,
  KpiCard,
  MoneyText,
  PageHeader,
  StatusBadge,
  useActionRunner,
  useTableUrlState,
  useToast,
  useStatusLabel,
} from "@/ui";

import { type CloseBlockers, closeBlocked } from "../close-blockers";
import { quarterMonths } from "../periods";
import type { getPeriodChecklist } from "../service/checklist";
import type { GenerationResult } from "../service/generate";
import type { StatementReviewRow } from "../service/statements";
import { ApproveButton } from "./approve-button";
import { DiscardDraftsButton, DiscardDraftsDialog } from "./discard-drafts";
import { CloseMonthButton, ReopenMonthButton } from "./period-actions";
import { REVIEW_FILTERS, type ReviewFilter, reviewTableDef } from "./table-defs";

/** What the page tells the screen about each contract (from the register). */
export interface ContractLabel {
  number: string;
  clientName: string;
}

export type MonthChecklist = Awaited<ReturnType<typeof getPeriodChecklist>>;

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const hasWarning = (r: StatementReviewRow, code: string) => r.warnings.some((w) => w.code === code);

type Translate = (key: string, values?: Record<string, number>) => string;

/** The counts a generation run returns, as the parts worth saying (zeros left out). */
export function generationSummary(t: Translate, r: GenerationResult): string {
  const parts = [
    r.created > 0 ? t("created", { count: r.created }) : null,
    r.regenerated > 0 ? t("updated", { count: r.regenerated }) : null,
    r.unchanged > 0 ? t("unchanged", { count: r.unchanged }) : null,
    r.stale > 0 ? t("stale", { count: r.stale }) : null,
    r.cancelled > 0 ? t("cancelled", { count: r.cancelled }) : null,
    r.failed.length > 0 ? t("failed", { count: r.failed.length }) : null,
  ].filter((x): x is string => x !== null);
  return parts.length > 0 ? parts.join(", ") : t("nothing");
}

/** What the last run did, shown above the table until the page is left. */
interface Outcome {
  result: GenerationResult;
  /** The statements of the ticked clients (empty for the whole month). */
  statementIds: string[];
  /** Contracts whose ticked act covered several addresses: it was split into new ones (ADR-115). */
  splitContracts: string[];
}

/** The review filter, applied on the loaded month (a few hundred rows). */
export function matchesReview(r: StatementReviewRow, show: ReviewFilter | undefined): boolean {
  switch (show) {
    case "warnings":
      return r.warnings.length > 0;
    case "no_vat_rule":
      return hasWarning(r, "NO_VAT_RULE");
    case "flagged":
      return r.needsRegeneration || r.inputsStale;
    case "changed":
      return r.previousTotalBani === null || r.previousTotalBani !== r.totalBani;
    default:
      return true;
  }
}

/**
 * One billing month (M2 phase 7): the blocking checklist, the generate
 * button and every statement with its change against last month. The
 * accountant reviews here before approval (phase 8). The button shows only
 * with billing.statement.generate; the service checks again.
 */
export function MonthScreen({
  checklist,
  rows,
  contracts,
  canGenerate,
  canApprove = false,
  approve,
  profileMissing = false,
  canSeeServicing = false,
  generate,
  closeBlockers,
  close,
  reopen,
  invoices,
  comparisonHref,
  pdfZipHref,
  discard,
}: {
  checklist: MonthChecklist;
  rows: StatementReviewRow[];
  contracts: Record<string, ContractLabel>;
  canGenerate: boolean;
  canApprove?: boolean;
  approve?: Action;
  /** No company details yet: approval would refuse, so the screen says where to add them. */
  profileMissing?: boolean;
  /** Links to the servicing queues only with servicing.read (else they 404). */
  canSeeServicing?: boolean;
  generate: Action;
  /** What still blocks closing (M2 phase 9); with `close` the button shows. */
  closeBlockers?: CloseBlockers;
  close?: Action;
  reopen?: Action;
  /** The month's invoices card (M2 phase 10), shown under the statements. */
  invoices?: ReactNode;
  /** The month's lines as XLSX for the parallel run (M2 phase 12), with billing.export. */
  comparisonHref?: string;
  /** Every statement PDF of the month as one ZIP, with billing.read. */
  pdfZipHref?: string;
  /** Deletes drafts (ADR-104), with the generate permission. */
  discard?: Action;
}) {
  const t = useTranslations("billing");
  const tn = useTranslations("nav");
  const locale = useLocale() as UiLocale;
  const run = useActionRunner();
  const toast = useToast();
  const to = useTranslations("billing.month.outcome");
  const [busy, setBusy] = useState(false);
  const [toDiscard, setToDiscard] = useState<string[] | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const summary = (data: unknown) => generationSummary(to, data as GenerationResult);
  const [state, setState] = useTableUrlState(reviewTableDef);
  const month = formatMonth(checklist.month, locale);
  const s = checklist.statements;
  const notSent = closeBlockers
    ? closeBlockers.notSent + closeBlockers.invoicesNotSent + closeBlockers.draftInvoices
    : 0;

  // Contracts with an act for each of several addresses (ADR-115): those rows name theirs.
  const several = useMemo(() => {
    const ids = rows.map((r) => r.contractId);
    return new Set(ids.filter((id, i) => ids.indexOf(id) !== i));
  }, [rows]);
  const show = state.filters.show as ReviewFilter | undefined;
  const q = state.q.trim().toLocaleLowerCase();
  const visible = useMemo(
    () =>
      rows.filter((r) => {
        if (!matchesReview(r, show)) return false;
        if (!q) return true;
        const c = contracts[r.contractId];
        return [c?.number, c?.clientName, r.number, r.address].some((v) =>
          v?.toLocaleLowerCase().includes(q),
        );
      }),
    [rows, show, q, contracts],
  );

  const onGenerate = async () => {
    setBusy(true);
    try {
      const result = await run(() => generate({ month: checklist.month }), summary);
      setOutcome({ result: result as GenerationResult, statementIds: [], splitContracts: [] });
    } catch {
      // The runner already showed the problem.
    } finally {
      setBusy(false);
    }
  };

  // Only the ticked clients' statements are generated again (remark 8); the others stay as they are.
  const onGenerateSelected = async (statementIds: readonly string[]) => {
    if (statementIds.length === 0) return;
    setBusy(true);
    try {
      const result = await run(
        () => generate({ month: checklist.month, statementIds: [...statementIds] }),
        summary,
      );
      const splitContracts = rows
        .filter((r) => r.address === null && statementIds.includes(r.id))
        .map((r) => r.contractId);
      setOutcome({
        result: result as GenerationResult,
        statementIds: [...statementIds],
        splitContracts,
      });
    } catch {
      // The runner already showed the problem.
    } finally {
      setBusy(false);
    }
  };

  // Approved statements among the ticked ones are left out: only drafts can be deleted.
  const onDiscardSelected = (statementIds: readonly string[]) => {
    const drafts = rows.filter((r) => r.status === "draft" && statementIds.includes(r.id));
    if (drafts.length === 0) toast.add({ tone: "info", title: t("discard.noDrafts") });
    else setToDiscard(drafts.map((r) => r.id));
  };

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<StatementReviewRow>[] = [
    {
      id: "client",
      header: t("review.client"),
      card: "title",
      hideable: false,
      sortValue: (r) => contracts[r.contractId]?.clientName,
      cell: (r) => (
        <span className="flex flex-col">
          <span className="font-medium">{contracts[r.contractId]?.clientName ?? "—"}</span>
          {r.address && several.has(r.contractId) ? (
            <span className="text-secondary text-text-muted">{r.address}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "contract",
      header: t("review.contract"),
      card: "subtitle",
      nowrap: true,
      sortValue: (r) => contracts[r.contractId]?.number,
      cell: (r) => <span className="numeric">{contracts[r.contractId]?.number ?? "—"}</span>,
    },
    {
      id: "status",
      header: t("review.status"),
      card: "badge",
      sortValue: (r) => statusLabel("statementVersion", r.status as "draft"),
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <StatusBadge domain="statementVersion" status={r.status as "draft"} />
          {r.quarterly ? <Badge tone="neutral">{t("review.quarterly")}</Badge> : null}
          {r.needsRegeneration ? <Badge tone="warning">{t("review.regenerate")}</Badge> : null}
          {r.inputsStale ? <Badge tone="warning">{t("review.stale")}</Badge> : null}
        </span>
      ),
    },
    {
      id: "elevators",
      header: t("review.elevators"),
      align: "end",
      sortValue: (r) => r.elevators,
      cell: (r) => <span className="numeric">{r.elevators}</span>,
    },
    {
      id: "idle",
      header: t("review.idleDays"),
      align: "end",
      // Stopped days and what they took off, in blue bold so the accountant sees them (remark 8).
      sortValue: (r) => r.idleDays,
      cell: (r) =>
        r.idleDays > 0 ? (
          <span className="flex flex-col items-end font-semibold text-primary">
            <span className="numeric">{r.idleDays}</span>
            {r.idleDeductionBani > 0n ? (
              <span className="text-secondary" title={t("review.idleDeduction")}>
                −<MoneyText bani={r.idleDeductionBani} />
              </span>
            ) : null}
          </span>
        ) : (
          <span className="numeric">0</span>
        ),
    },
    {
      id: "parts",
      header: t("review.parts"),
      align: "end",
      sortValue: (r) => r.parts,
      cell: (r) => <span className="numeric">{r.parts}</span>,
    },
    {
      id: "total",
      header: t("review.total"),
      align: "end",
      sortValue: (r) => r.totalBani,
      cell: (r) =>
        r.idleDeductionBani > 0n ? (
          <span className="font-semibold text-primary">
            <MoneyText bani={r.totalBani} />
          </span>
        ) : (
          <MoneyText bani={r.totalBani} />
        ),
    },
    {
      id: "change",
      header: t("review.change"),
      align: "end",
      nowrap: true,
      sortValue: (r) => (r.previousTotalBani === null ? null : r.totalBani - r.previousTotalBani),
      cell: (r) => <Change now={r.totalBani} before={r.previousTotalBani} />,
    },
    {
      id: "warnings",
      header: t("review.warnings"),
      sortValue: (r) => new Set(r.warnings.map((w) => w.code)).size,
      cell: (r) =>
        r.warnings.length === 0 ? null : (
          <span className="flex flex-wrap gap-1">
            {[...new Set(r.warnings.map((w) => w.code))].map((code) => (
              <Badge key={code} tone={code === "NO_VAT_RULE" ? "danger" : "warning"}>
                {t.has(`warnings.${code}`) ? t(`warnings.${code}` as never) : code}
              </Badge>
            ))}
          </span>
        ),
    },
  ];

  const closed = checklist.status === "closed";
  return (
    <>
      <PageHeader
        title={t("month.title", { month })}
        description={t("month.description")}
        breadcrumbs={[
          { label: tn("groupBilling") },
          { label: t("periods.title"), href: "/billing/periods" },
          { label: month },
        ]}
        status={<StatusBadge domain="period" status={checklist.status} />}
        meta={
          checklist.generatedAt ? (
            <span>
              {t("month.lastGenerated")}{" "}
              <DateText value={checklist.generatedAt} format="datetime" />
            </span>
          ) : null
        }
        actions={
          <>
            {pdfZipHref && s.live > 0 ? (
              <a href={pdfZipHref} download className={buttonVariants({ variant: "secondary" })}>
                <Download aria-hidden className="size-4" />
                {t("month.downloadPdfs")}
              </a>
            ) : null}
            {comparisonHref && s.statements > 0 ? (
              <a
                href={comparisonHref}
                download
                className={buttonVariants({ variant: "secondary" })}
              >
                <Download aria-hidden className="size-4" />
                {t("comparison.download")}
              </a>
            ) : null}
            {closed ? (
              reopen ? (
                <ReopenMonthButton month={checklist.month} reopen={reopen} />
              ) : null
            ) : (
              <>
                {canGenerate ? (
                  <Button
                    variant={canApprove && s.drafts > 0 ? "secondary" : "primary"}
                    iconLeft={<RefreshCw />}
                    loading={busy}
                    onClick={onGenerate}
                    data-guide="billing.generate"
                  >
                    {s.statements === 0 ? t("month.generate") : t("month.regenerate")}
                  </Button>
                ) : null}
                {canApprove && approve && s.drafts > 0 && !profileMissing ? (
                  <ApproveButton
                    month={checklist.month}
                    count={s.drafts}
                    issueDate={lastDayOfMonth(checklist.month)}
                    approve={approve}
                  />
                ) : null}
                {discard && s.drafts > 0 ? (
                  <DiscardDraftsButton month={checklist.month} count={s.drafts} discard={discard} />
                ) : null}
                {close && closeBlockers && s.statements > 0 ? (
                  <CloseMonthButton
                    month={checklist.month}
                    blockers={closeBlockers}
                    close={close}
                  />
                ) : null}
              </>
            )}
          </>
        }
      />

      <div className="flex flex-col gap-section">
        {close &&
        closeBlockers &&
        !closed &&
        s.statements > 0 &&
        s.drafts === 0 &&
        closeBlocked(closeBlockers) ? (
          <Alert tone="info" title={t("close.notReady")}>
            {closeBlockers.flagged + notSent > 0 ? (
              <p>{t("close.notReadyHint", { flagged: closeBlockers.flagged, notSent })}</p>
            ) : null}
            {closeBlockers.openEdits > 0 ? (
              <p>{t("close.openEdits", { count: closeBlockers.openEdits })}</p>
            ) : null}
            {closeBlockers.undecided.length > 0 ? (
              <p>
                {t("close.undecided", {
                  contracts: closeBlockers.undecided.map((c) => c.number).join(", "),
                })}
              </p>
            ) : null}
            {closeBlockers.notBilled.length > 0 ? (
              <p>
                {t("close.notBilled", {
                  contracts: closeBlockers.notBilled
                    .map((c) => (c.address ? `${c.number} (${c.address})` : c.number))
                    .join(", "),
                })}
              </p>
            ) : null}
          </Alert>
        ) : null}
        {profileMissing ? (
          <Alert
            tone="warning"
            title={t("month.profileMissing")}
            action={
              <Link
                href="/billing/settings/company"
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                {t("month.profileMissingAction")}
              </Link>
            }
          />
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label={t("month.kpiStatements")} value={String(s.statements)} />
          <KpiCard label={t("month.kpiDrafts")} value={String(s.drafts)} />
          <KpiCard label={t("month.kpiApproved")} value={String(s.live)} />
          <KpiCard label={t("month.kpiTotal")} value={<MoneyText bani={s.monthTotalBani} />} />
        </div>

        <Card title={t("checklist.title")} data-guide="billing.checklist">
          <div className="flex flex-col gap-3">
            {checklist.ready && s.statements > 0 ? (
              <Alert tone="success" title={t("checklist.ready")} />
            ) : null}
            <ul className="flex flex-col gap-2" aria-label={t("checklist.title")}>
              <CheckItem
                ok={checklist.servicing.reportedIdle === 0}
                text={t("checklist.reportedIdle", { count: checklist.servicing.reportedIdle })}
                href={canSeeServicing ? "/servicing/idle-periods" : undefined}
              />
              <CheckItem
                ok={checklist.servicing.requestedParts === 0}
                text={t("checklist.requestedParts", { count: checklist.servicing.requestedParts })}
                href={canSeeServicing ? "/servicing/parts" : undefined}
              />
              <CheckItem
                ok={checklist.servicing.unpricedParts === 0}
                text={t("checklist.unpricedParts", { count: checklist.servicing.unpricedParts })}
                href={canSeeServicing ? "/servicing/parts#awaiting-price" : undefined}
              />
              <CheckItem
                ok={checklist.servicing.openEndedIdle === 0}
                soft
                text={t("checklist.openEndedIdle", { count: checklist.servicing.openEndedIdle })}
              />
              <CheckItem
                ok={checklist.uncoveredElevators.length === 0}
                soft
                text={t("checklist.uncovered", { count: checklist.uncoveredElevators.length })}
                detail={checklist.uncoveredElevators
                  .slice(0, 20)
                  .map((e) => e.code)
                  .join(", ")}
              />
              <CheckItem
                ok={s.needsRegeneration === 0}
                text={t("checklist.needsRegeneration", { count: s.needsRegeneration })}
              />
              <CheckItem
                ok={s.noVatRule === 0}
                text={t("checklist.noVatRule", { count: s.noVatRule })}
                href="/billing/settings/vat"
              />
              <CheckItem
                ok={s.zeroFee === 0}
                soft
                text={t("checklist.zeroFee", { count: s.zeroFee })}
              />
              <CheckItem
                ok={s.inputsStale === 0}
                soft
                text={t("checklist.inputsStale", { count: s.inputsStale })}
              />
              {checklist.quarterlyLater.length > 0 ? (
                <li className="flex flex-wrap items-center gap-2">
                  <Badge tone="info">{t("checklist.later")}</Badge>
                  <span>
                    {t("checklist.quarterlyLater", {
                      count: checklist.quarterlyLater.length,
                      month: formatMonth(quarterMonths(checklist.month)[2], locale),
                    })}
                  </span>
                  <span className="text-secondary text-text-muted numeric">
                    {checklist.quarterlyLater
                      .slice(0, 20)
                      .map((c) => c.number)
                      .join(", ")}
                  </span>
                </li>
              ) : null}
            </ul>
          </div>
        </Card>

        {outcome ? (
          <GenerationOutcome
            outcome={outcome}
            rows={rows}
            contracts={contracts}
            approveCount={canApprove && approve && !profileMissing ? s.drafts : 0}
            onDismiss={() => setOutcome(null)}
          />
        ) : null}
        <DataTable
          tableId="billing-review"
          label={t("review.title", { month })}
          columns={columns}
          rows={visible}
          getRowId={(r) => r.id}
          state={state}
          onStateChange={setState}
          status="ready"
          rowHref={(r) => `/billing/statements/${r.id}`}
          linkAs={Link}
          bulkActions={
            canGenerate && !closed
              ? [
                  {
                    id: "generate-selected",
                    label: t("month.generateSelected"),
                    icon: <RefreshCw />,
                    onRun: (ids) => void onGenerateSelected(ids),
                  },
                  ...(discard
                    ? [
                        {
                          id: "discard-selected",
                          label: t("discard.selected"),
                          icon: <Trash2 />,
                          tone: "danger" as const,
                          onRun: (ids: readonly string[]) => onDiscardSelected(ids),
                        },
                      ]
                    : []),
                ]
              : []
          }
          empty={
            rows.length === 0
              ? { title: t("review.empty"), description: t("review.emptyHint") }
              : { title: t("review.noMatch") }
          }
          toolbar={
            <FilterBar
              state={state}
              onStateChange={setState}
              searchPlaceholder={t("review.search")}
              filters={[
                {
                  id: "show",
                  label: t("review.show"),
                  kind: "single",
                  options: REVIEW_FILTERS.map((f) => ({
                    value: f,
                    label: t(`review.filters.${f}`),
                  })),
                },
              ]}
            />
          }
        />
        {discard ? (
          <DiscardDraftsDialog
            open={toDiscard !== null}
            onOpenChange={(open) => (open ? undefined : setToDiscard(null))}
            month={checklist.month}
            statementIds={toDiscard ?? undefined}
            count={toDiscard?.length ?? 0}
            discard={discard}
          />
        ) : null}
        {s.live > 0 || s.statements > 0 ? invoices : null}
      </div>
    </>
  );
}

function Change({ now, before }: { now: bigint; before: bigint | null }) {
  const t = useTranslations("billing");
  if (before === null) return <Badge tone="info">{t("review.new")}</Badge>;
  const diff = now - before;
  if (diff === 0n) return <span className="text-text-subtle">—</span>;
  return (
    <span className={diff > 0n ? "text-text" : "text-warning"}>
      {diff > 0n ? "+" : "−"}
      <MoneyText bani={diff > 0n ? diff : -diff} />
    </span>
  );
}

function CheckItem({
  ok,
  soft = false,
  text,
  detail,
  href,
}: {
  ok: boolean;
  /** Worth a look but does not block approval. */
  soft?: boolean;
  text: string;
  detail?: string;
  href?: string;
}) {
  const t = useTranslations("billing");
  const tone = ok ? "success" : soft ? "warning" : "danger";
  const label = ok ? t("checklist.ok") : soft ? t("checklist.check") : t("checklist.blocks");
  return (
    <li className="flex flex-wrap items-center gap-2">
      <Badge tone={tone}>{label}</Badge>
      {href && !ok ? (
        <Link href={href} className="text-primary underline-offset-2 hover:underline">
          {text}
        </Link>
      ) : (
        <span className={ok ? "text-text-muted" : "text-text"}>{text}</span>
      )}
      {detail && !ok ? (
        <span className="text-secondary text-text-muted numeric">{detail}</span>
      ) : null}
    </li>
  );
}

/**
 * The result of "Generate again" (Max, 2026-12-14: "nothing happens when
 * generating"): what changed, a link to each ticked client's statement and
 * the next step. A draft whose inputs did not change keeps its numbers.
 */
function GenerationOutcome({
  outcome,
  rows,
  contracts,
  approveCount,
  onDismiss,
}: {
  outcome: Outcome;
  rows: StatementReviewRow[];
  contracts: Record<string, ContractLabel>;
  approveCount: number;
  onDismiss: () => void;
}) {
  const to = useTranslations("billing.month.outcome");
  const { result } = outcome;
  const picked = rows.filter(
    (r) => outcome.statementIds.includes(r.id) || outcome.splitContracts.includes(r.contractId),
  );
  const changed = result.created + result.regenerated;
  return (
    <Alert
      tone={result.failed.length > 0 ? "warning" : changed > 0 ? "success" : "info"}
      title={generationSummary(to, result)}
      action={
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {to("dismiss")}
        </Button>
      }
    >
      <div className="flex flex-col gap-2">
        {changed === 0 && result.unchanged > 0 ? <p>{to("unchangedHint")}</p> : null}
        {picked.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {picked.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-2">
                <span className="font-medium text-text">
                  {contracts[r.contractId]?.clientName ?? "—"}
                </span>
                <span className="numeric">{contracts[r.contractId]?.number ?? ""}</span>
                {r.address ? <span>{r.address}</span> : null}
                <MoneyText bani={r.totalBani} />
                <Link
                  href={`/billing/statements/${r.id}`}
                  className="text-primary underline-offset-2 hover:underline"
                >
                  {to("open")}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        <p>{approveCount > 0 ? to("nextApprove", { count: approveCount }) : to("next")}</p>
      </div>
    </Alert>
  );
}
