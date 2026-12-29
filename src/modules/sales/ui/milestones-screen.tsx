"use client";

import { FileCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  MoneyText,
  PageHeader,
  StatusBadge,
  Tabs,
  useActionRunner,
  useIdempotencyKey,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { formatAmount } from "@/platform/money";

import { useDueLabel } from "./offers-panel";
import { MILESTONE_TABS, type MilestoneTab } from "./view";

/** One payment milestone for accounting (serializable, names resolved by the page). */
export interface MilestoneRowView {
  id: string;
  label: string;
  amountBani: bigint;
  dueKind: string;
  dueStage: string | null;
  dueOn: string | null;
  /** When it became due (signing or stage), else null. */
  dueAt: string | null;
  due: boolean;
  client: string;
  /** The sales contract's page (CRM revision 2: milestones on the contract). */
  contractId: string;
  /** Null for a contract made by hand (ADR-082). */
  offerNumber: string | null;
  opportunityId: string | null;
  registerNumber: string | null;
  /** The statement billing issued for it (M8), when the reader may see billing. */
  statement: {
    id: string;
    number: string | null;
    paymentStatus: "unpaid" | "partial" | "paid";
  } | null;
}

type Issue = (values: unknown) => Promise<ActionResult<unknown>>;

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

/**
 * Issues one milestone's statement and invoice (M8, ADR-061) after a
 * confirmation; the idempotency key makes a double click issue once, and the
 * service issues once per milestone anyway.
 */
function IssueButton({ row, issue }: { row: MilestoneRowView; issue: Issue }) {
  const t = useTranslations("sales.milestonesPage");
  const run = useActionRunner();
  const key = useIdempotencyKey();
  const [open, setOpen] = useState(false);
  const onConfirm = async () => {
    await run(() => issue(key.withKey({ milestoneId: row.id })), t("issued"));
    key.renew();
  };
  return (
    <>
      <Button
        data-guide="milestones.issue"
        size="sm"
        variant="secondary"
        iconLeft={<FileCheck />}
        onClick={() => setOpen(true)}
      >
        {t("issue")}
      </Button>
      <ConfirmDialog
        guideId="milestones.issue-yes"
        open={open}
        onOpenChange={setOpen}
        title={t("issueTitle", { label: row.label })}
        description={t("issueDescription", { amount: formatAmount(row.amountBani) })}
        confirmLabel={t("issueConfirm")}
        onConfirm={onConfirm}
      />
    </>
  );
}

/**
 * Payment milestones of installation contracts (M6 phase 7, ADR-059): due
 * ones first. With `issue` (M8, billing.statement.approve) a due milestone of
 * a registered contract gets "Issue Statement".
 */
export function MilestonesScreen({
  tab,
  rows,
  issue,
}: {
  tab: MilestoneTab;
  rows: MilestoneRowView[];
  issue?: Issue;
}) {
  const t = useTranslations("sales.milestonesPage");
  const when = useDueLabel();
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useTableUrlState(tableDef);
  const statusLabel = useStatusLabel();
  const columns: SortableColumn<MilestoneRowView>[] = [
    {
      id: "label",
      header: t("milestone"),
      card: "title",
      hideable: false,
      sortValue: (m) => m.label,
      cell: (m) => <span className="font-medium">{m.label}</span>,
    },
    {
      id: "client",
      header: t("client"),
      card: "subtitle",
      sortValue: (m) => m.client,
      cell: (m) => m.client,
    },
    {
      id: "contract",
      header: t("contract"),
      nowrap: true,
      sortValue: (m) => [m.registerNumber, m.offerNumber].filter(Boolean).join(" · "),
      cell: (m) => {
        const label =
          [m.registerNumber, m.offerNumber].filter((x): x is string => !!x).join(" · ") || "—";
        return (
          <Link href={`/sales/contracts/${m.contractId}`} className="text-primary hover:underline">
            {label}
          </Link>
        );
      },
    },
    { id: "when", header: t("when"), sortValue: (m) => m.dueOn, cell: (m) => when(m) },
    {
      id: "dueAt",
      header: t("dueSince"),
      nowrap: true,
      sortValue: (m) => m.dueAt ?? (m.due ? m.dueOn : null),
      cell: (m) =>
        m.dueAt ? (
          <DateText value={m.dueAt} />
        ) : m.due && m.dueOn ? (
          <DateText value={m.dueOn} />
        ) : (
          "—"
        ),
    },
    {
      id: "amount",
      header: t("amount"),
      align: "end",
      nowrap: true,
      sortValue: (m) => m.amountBani,
      cell: (m) => <MoneyText bani={m.amountBani} />,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (m) =>
        m.statement
          ? statusLabel("payment", m.statement.paymentStatus)
          : statusLabel("milestone", m.due ? "due" : "upcoming"),
      cell: (m) =>
        m.statement ? (
          <StatusBadge domain="payment" status={m.statement.paymentStatus} />
        ) : (
          <StatusBadge domain="milestone" status={m.due ? "due" : "upcoming"} />
        ),
    },
    {
      id: "statement",
      header: t("statement"),
      nowrap: true,
      sortValue: (m) => m.statement?.number,
      cell: (m) =>
        m.statement ? (
          <Link
            href={`/billing/statements/${m.statement.id}`}
            className="text-primary hover:underline"
          >
            {m.statement.number ?? "—"}
          </Link>
        ) : issue && m.due && m.registerNumber ? (
          <IssueButton row={m} issue={issue} />
        ) : m.due && !m.registerNumber ? (
          <span className="text-sm text-text-muted">{t("notRegistered")}</span>
        ) : (
          "—"
        ),
    },
  ];
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("title") }]}
      />
      <Tabs
        guideId="milestones.tab"
        panels={false}
        value={tab}
        onValueChange={(v) => router.push(`${pathname}?tab=${v}`)}
        items={MILESTONE_TABS.map((v) => ({ value: v, label: t(`tabs.${v}`), content: null }))}
      />
      <DataTable
        tableId={`sales-milestones-${tab}`}
        label={t(`tabs.${tab}`)}
        columns={columns}
        rows={rows}
        getRowId={(m) => m.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t(`empty.${tab}`) }}
      />
    </>
  );
}
