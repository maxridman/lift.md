"use client";

import { CalendarCog } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  DataTable,
  type SortableColumn,
  defineTableState,
  DescriptionList,
  EmptyState,
  MoneyText,
  PageHeader,
  StatusBadge,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { type ContractRowView, EditMilestonesDrawer, reference } from "./contracts-screen";
import { useDueLabel } from "./offers-panel";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50],
  defaultPageSize: 50,
});

/** One payment milestone on the contract page (serializable). */
export interface ContractMilestoneView {
  id: string;
  version: number;
  label: string;
  amountBani: bigint;
  dueKind: "signing" | "stage" | "date";
  dueStage: string | null;
  dueOn: string | null;
  due: boolean;
  /** Its statement of works and invoice once billed, with billing.read. */
  statement: {
    id: string;
    number: string | null;
    paymentStatus: "unpaid" | "partial" | "paid";
  } | null;
  /** Billed, but the reader can't open billing. */
  billed: boolean;
}

/**
 * One sales contract with its payment milestones (CRM revision 2 PR E,
 * ADR-082): each milestone links to its statement once billed, and the
 * contract to its offer, register contract and project when the reader may
 * open them. Management changes milestones not yet due or billed here.
 */
export function ContractScreen({
  contract,
  origin,
  clientHref,
  registerHref,
  milestones,
  updateMilestones,
  notices,
}: {
  contract: ContractRowView;
  origin: "offer" | "manual";
  clientHref: string | null;
  registerHref: string | null;
  milestones: ContractMilestoneView[];
  /** With sales.milestone.write while some milestone is still open. */
  updateMilestones?: Action;
  /** Slot: "Send the client a payment notice now?" per due milestone (ADR-086). */
  notices?: ReactNode;
}) {
  const t = useTranslations("sales.contracts");
  const tm = useTranslations("sales.milestones");
  const tn = useTranslations("nav");
  const dueLabel = useDueLabel();
  const [editing, setEditing] = useState(false);
  const [state, setState] = useTableUrlState(tableDef);
  const ref = reference(contract);
  const statusLabel = useStatusLabel();
  const columns: SortableColumn<ContractMilestoneView>[] = [
    {
      id: "label",
      header: tm("milestone"),
      card: "title",
      hideable: false,
      sortValue: (m) => m.label,
      cell: (m) => <span className="font-medium">{m.label}</span>,
    },
    {
      id: "amount",
      header: tm("amount"),
      align: "end",
      sortValue: (m) => m.amountBani,
      cell: (m) => <MoneyText bani={m.amountBani} />,
    },
    {
      id: "when",
      header: tm("when"),
      sortValue: (m) => m.dueOn,
      cell: (m) => dueLabel(m),
    },
    {
      id: "status",
      header: tm("status"),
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
      header: tm("statement"),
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
        ) : m.billed ? (
          t("billed")
        ) : (
          "—"
        ),
    },
  ];
  return (
    <>
      <PageHeader
        title={`${ref} · ${contract.title}`}
        status={<StatusBadge domain="salesContract" status={contract.status} />}
        breadcrumbs={[
          { label: tn("groupSales") },
          { label: t("title"), href: "/sales/contracts" },
          { label: ref },
        ]}
        actions={
          updateMilestones && contract.editableMilestones?.length ? (
            <Button variant="secondary" iconLeft={<CalendarCog />} onClick={() => setEditing(true)}>
              {t("editMilestones")}
            </Button>
          ) : undefined
        }
      />
      {notices}
      <Card>
        <DescriptionList
          items={[
            { label: t("subject"), value: contract.title },
            {
              label: t("client"),
              value: clientHref ? (
                <Link href={clientHref} className="text-primary hover:underline">
                  {contract.client}
                </Link>
              ) : (
                contract.client
              ),
            },
            { label: t("origin"), value: t(`origins.${origin}`) },
            {
              label: t("offer"),
              value:
                contract.offerNumber && contract.opportunityId ? (
                  <Link
                    href={`/sales/opportunities/${contract.opportunityId}?tab=offers`}
                    className="text-primary hover:underline"
                  >
                    {contract.offerNumber}
                  </Link>
                ) : (
                  (contract.offerNumber ?? "—")
                ),
            },
            {
              label: t("registerNumber"),
              value:
                contract.registerNumber && registerHref ? (
                  <Link href={registerHref} className="text-primary hover:underline">
                    {contract.registerNumber}
                  </Link>
                ) : (
                  (contract.registerNumber ?? t("notRegistered"))
                ),
            },
            { label: t("total"), value: <MoneyText bani={contract.totalGrossBani} /> },
            {
              label: t("project"),
              value: contract.projectId ? (
                <Link
                  href={`/projects/${contract.projectId}`}
                  className="text-primary hover:underline"
                >
                  {t("openProject")}
                </Link>
              ) : (
                "—"
              ),
            },
          ]}
        />
      </Card>
      <Card title={t("milestonesTitle")}>
        {milestones.length === 0 ? (
          <EmptyState title={t("noMilestones")} />
        ) : (
          <DataTable
            tableId="sales-contract-milestones"
            label={t("milestonesTitle")}
            columns={columns}
            rows={milestones}
            getRowId={(m) => m.id}
            state={state}
            onStateChange={setState}
            status="ready"
            empty={{ title: t("noMilestones") }}
          />
        )}
      </Card>
      {editing && updateMilestones && contract.editableMilestones ? (
        <EditMilestonesDrawer
          contract={contract}
          milestones={contract.editableMilestones}
          onClose={() => setEditing(false)}
          action={updateMilestones}
        />
      ) : null}
    </>
  );
}
