"use client";

import { CalendarCog, FilePlus2, Stamp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  Tabs,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import {
  createManualContractFormSchema,
  registerContractSchema,
  REGISTERED_KINDS,
  updateMilestonesSchema,
} from "../schemas";
import { milestoneRowsField, plannedBani } from "./milestone-fields";
import { CONTRACT_TABS, type ContractTab } from "./view";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** One sales contract in the list (serializable, names resolved by the page). */
export interface ContractRowView {
  id: string;
  /** Null for a contract made by hand (ADR-082). */
  offerNumber: string | null;
  title: string;
  /** Link to the opportunity, when the reader sees sales. */
  opportunityId: string | null;
  client: string;
  status: ContractTab;
  totalGrossBani: bigint;
  /** The register contract's number once registered (with register.read). */
  registerNumber: string | null;
  projectId: string | null;
  createdAt: string;
  /** Milestones not yet due or invoiced, and the sum of the fixed ones (with sales.milestone.write). */
  editableMilestones?: EditableMilestone[];
  fixedMilestonesBani?: bigint;
}

/** A milestone management may still change (M8 phase 2). */
export interface EditableMilestone {
  id: string;
  version: number;
  label: string;
  amountBani: bigint;
  dueKind: "signing" | "stage" | "date";
  dueOn: string | null;
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

/**
 * Sales contracts by status (M6 phase 7, ADR-059). "Register" shows with
 * sales.contract.register and register.contract.write; the service checks again.
 */
export function ContractsScreen({
  tab,
  rows,
  canRegister,
  canSeeProjects,
  register,
  updateMilestones,
  create,
  sites = [],
}: {
  tab: ContractTab;
  rows: ContractRowView[];
  canRegister: boolean;
  canSeeProjects: boolean;
  register: Action;
  /** With sales.contract.register and register.contract.write: a contract made by hand (ADR-082). */
  create?: Action;
  /** Client and building choices for it ("clientId:buildingId"). */
  sites?: readonly { value: string; label: string; hint?: string }[];
  /** With sales.milestone.write: change milestones not yet due (M8). */
  updateMilestones?: Action;
}) {
  const t = useTranslations("sales.contracts");
  const to = useTranslations("sales.offers");
  const tp = useTranslations("projects");
  const tn = useTranslations("nav");
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useTableUrlState(tableDef);
  const [registering, setRegistering] = useState<ContractRowView | null>(null);
  const [editing, setEditing] = useState<ContractRowView | null>(null);
  const editable = (c: ContractRowView) =>
    updateMilestones !== undefined && c.status !== "cancelled" && !!c.editableMilestones?.length;
  const statusLabel = useStatusLabel();
  const columns: SortableColumn<ContractRowView>[] = [
    {
      id: "offer",
      header: t("offer"),
      card: "title",
      hideable: false,
      nowrap: true,
      sortValue: (c) => reference(c),
      cell: (c) => (
        <Link
          href={`/sales/contracts/${c.id}`}
          className="font-medium text-primary numeric hover:underline"
        >
          {reference(c)}
        </Link>
      ),
    },
    {
      id: "title",
      header: t("subject"),
      card: "subtitle",
      sortValue: (c) => c.title,
      cell: (c) => c.title,
    },
    { id: "client", header: t("client"), sortValue: (c) => c.client, cell: (c) => c.client },
    {
      id: "total",
      header: t("total"),
      align: "end",
      nowrap: true,
      sortValue: (c) => c.totalGrossBani,
      cell: (c) => <MoneyText bani={c.totalGrossBani} />,
    },
    {
      id: "number",
      header: t("registerNumber"),
      nowrap: true,
      sortValue: (c) => c.registerNumber,
      cell: (c) => c.registerNumber ?? "—",
    },
    ...(canSeeProjects
      ? [
          {
            id: "project",
            header: t("project"),
            sortValue: (c: ContractRowView) => (c.projectId ? t("openProject") : null),
            cell: (c: ContractRowView) =>
              c.projectId ? (
                <Link
                  href={`/projects/${c.projectId}`}
                  className="font-medium text-primary hover:underline"
                >
                  {t("openProject")}
                </Link>
              ) : (
                "—"
              ),
          },
        ]
      : []),
    {
      id: "createdAt",
      header: t("approvedOn"),
      nowrap: true,
      sortValue: (c) => c.createdAt,
      cell: (c) => <DateText value={c.createdAt} />,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (c) => statusLabel("salesContract", c.status),
      cell: (c) => <StatusBadge domain="salesContract" status={c.status} />,
    },
    ...((canRegister && tab === "awaiting_registration") || rows.some(editable)
      ? [
          {
            id: "actions",
            header: t("actions"),
            align: "end" as const,
            sortable: false as const,
            cell: (c: ContractRowView) => (
              <div className="flex flex-wrap justify-end gap-2">
                {canRegister && tab === "awaiting_registration" ? (
                  <Button
                    data-guide="sales-contracts.register"
                    size="sm"
                    variant="secondary"
                    iconLeft={<Stamp />}
                    onClick={() => setRegistering(c)}
                  >
                    {t("register")}
                  </Button>
                ) : null}
                {editable(c) ? (
                  <Button
                    data-guide="sales-contracts.milestones"
                    size="sm"
                    variant="ghost"
                    iconLeft={<CalendarCog />}
                    onClick={() => setEditing(c)}
                  >
                    {t("editMilestones")}
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupSales") }, { label: t("title") }]}
        actions={
          create ? (
            <Button iconLeft={<FilePlus2 />} onClick={() => setCreating(true)}>
              {t("newContract")}
            </Button>
          ) : undefined
        }
      />
      <Tabs
        guideId="sales-contracts.tab"
        panels={false}
        value={tab}
        onValueChange={(v) => router.push(`${pathname}?tab=${v}`)}
        items={CONTRACT_TABS.map((v) => ({ value: v, label: t(`tabs.${v}`), content: null }))}
      />
      <DataTable
        tableId={`sales-contracts-${tab}`}
        label={t(`tabs.${tab}`)}
        columns={columns}
        rows={rows}
        getRowId={(c) => c.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t(`empty.${tab}`) }}
      />
      {registering ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setRegistering(null)}
          formId="register-contract"
          title={t("registerTitle", { number: reference(registering) })}
          description={registering.client}
          schema={registerContractSchema}
          defaults={{ id: registering.id, kind: "installation", paymentTermsDays: 15 }}
          fields={[
            {
              name: "kind",
              label: t("kind"),
              kind: "select",
              required: true,
              hint: t("kindHint"),
              options: REGISTERED_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })),
            },
            { name: "number", label: t("number"), required: true },
            { name: "signedOn", label: t("signedOn"), kind: "date", required: true },
            { name: "paymentTermsDays", label: t("paymentTermsDays"), kind: "int" },
          ]}
          action={register}
          success={t("registered")}
          submitLabel={t("register")}
          idempotent
        />
      ) : null}
      {creating && create ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setCreating(false)}
          formId="new-sales-contract"
          title={t("newContract")}
          intro={t("newContractIntro")}
          schema={createManualContractFormSchema}
          defaults={{
            kind: "installation",
            paymentTermsDays: 15,
            milestones: [
              {
                label: to("advance"),
                amountBani: null,
                dueKind: "signing",
                dueStage: "",
                dueOn: null,
              },
            ],
          }}
          fields={[
            { name: "site", label: t("site"), kind: "search", options: sites, required: true },
            { name: "title", label: t("subject"), required: true, hint: t("subjectHint") },
            {
              name: "kind",
              label: t("kind"),
              kind: "select",
              required: true,
              hint: t("kindHint"),
              options: REGISTERED_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })),
            },
            { name: "number", label: t("number"), required: true },
            { name: "signedOn", label: t("signedOn"), kind: "date", required: true },
            { name: "paymentTermsDays", label: t("paymentTermsDays"), kind: "int" },
            { name: "totalGrossBani", label: t("total"), kind: "money", required: true },
            milestoneRowsField(to, tp, { manual: true }),
          ]}
          summary={(values) => {
            const total = typeof values.totalGrossBani === "bigint" ? values.totalGrossBani : 0n;
            return (
              <dl className="flex justify-between gap-4 text-secondary">
                <dt className="font-medium">{to("leftToPlan")}</dt>
                <dd className="text-right font-medium">
                  <MoneyText bani={total - plannedBani(values)} />
                </dd>
              </dl>
            );
          }}
          action={create}
          success={t("created")}
          submitLabel={t("createContract")}
          idempotent
        />
      ) : null}
      {editing && updateMilestones && editing.editableMilestones ? (
        <EditMilestonesDrawer
          contract={editing}
          milestones={editing.editableMilestones}
          onClose={() => setEditing(null)}
          action={updateMilestones}
        />
      ) : null}
    </>
  );
}

/**
 * Changes the milestones not yet due or invoiced (M8 phase 2): label,
 * amount and a dated milestone's date, with a reason. The amounts still add
 * up to the contract total; the due kind and stage stay as offered.
 */
export function EditMilestonesDrawer({
  contract,
  milestones,
  onClose,
  action,
}: {
  contract: ContractRowView;
  milestones: EditableMilestone[];
  onClose: () => void;
  action: Action;
}) {
  const t = useTranslations("sales.contracts");
  const to = useTranslations("sales.offers");
  const available = contract.totalGrossBani - (contract.fixedMilestonesBani ?? 0n);
  return (
    <SchemaFormDrawer
      open
      onOpenChange={(o) => !o && onClose()}
      formId="edit-milestones"
      title={t("editMilestonesTitle", { number: reference(contract) })}
      description={contract.client}
      intro={t("editMilestonesIntro")}
      schema={updateMilestonesSchema}
      defaults={{
        contractId: contract.id,
        reason: "",
        milestones: milestones.map((m) => ({
          id: m.id,
          version: m.version,
          label: m.label,
          amountBani: m.amountBani,
          dueOn: m.dueOn,
        })),
      }}
      fields={[
        {
          name: "milestones",
          label: to("milestones"),
          kind: "rows",
          rows: {
            legend: (i) =>
              `${to("milestone", { index: i + 1 })} · ${to(`dueKinds.${milestones[i]?.dueKind ?? "signing"}`)}`,
            fields: [
              { name: "label", label: to("milestoneLabel"), required: true },
              { name: "amountBani", label: to("amount"), kind: "money", required: true },
              { name: "dueOn", label: to("dueOnLabel"), kind: "date", hint: t("dueOnEditHint") },
            ],
          },
        },
        { name: "reason", label: t("reason"), kind: "textarea", required: true },
      ]}
      summary={(values) => {
        const rows = Array.isArray(values.milestones) ? values.milestones : [];
        const planned = rows.reduce(
          (sum: bigint, m: Record<string, unknown>) =>
            sum + (typeof m.amountBani === "bigint" ? m.amountBani : 0n),
          0n,
        );
        return (
          <dl className="flex flex-col gap-1 text-secondary">
            <div className="flex justify-between gap-4">
              <dt className="text-text-muted">{t("editable")}</dt>
              <dd className="text-right">
                <MoneyText bani={available} />
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="font-medium">{to("leftToPlan")}</dt>
              <dd className="text-right font-medium">
                <MoneyText bani={available - planned} />
              </dd>
            </div>
          </dl>
        );
      }}
      action={action}
      success={t("milestonesChanged")}
      submitLabel={t("saveMilestones")}
    />
  );
}

/** How a contract is named in lists: its offer number, else its register number. */
export function reference(c: Pick<ContractRowView, "offerNumber" | "registerNumber">): string {
  return c.offerNumber ?? c.registerNumber ?? "—";
}
