"use client";

import { Stamp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  StatusBadge,
  Tabs,
  useTableUrlState,
} from "@/ui";

import { registerContractSchema, REGISTERED_KINDS } from "../schemas";
import { CONTRACT_TABS, type ContractTab } from "./view";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** One sales contract in the list (serializable, names resolved by the page). */
export interface ContractRowView {
  id: string;
  offerNumber: string;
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
}

const tableDef = defineTableState({
  sortable: [],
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
}: {
  tab: ContractTab;
  rows: ContractRowView[];
  canRegister: boolean;
  canSeeProjects: boolean;
  register: Action;
}) {
  const t = useTranslations("sales.contracts");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useTableUrlState(tableDef);
  const [registering, setRegistering] = useState<ContractRowView | null>(null);
  const start = state.cursor ? Number(state.cursor) : 0;
  const page = {
    items: rows.slice(start, start + state.pageSize),
    nextCursor: start + state.pageSize < rows.length ? String(start + state.pageSize) : null,
  };
  const columns: DataTableColumn<ContractRowView>[] = [
    {
      id: "offer",
      header: t("offer"),
      card: "title",
      hideable: false,
      nowrap: true,
      cell: (c) =>
        c.opportunityId ? (
          <Link
            href={`/sales/opportunities/${c.opportunityId}?tab=offers`}
            className="font-medium text-primary hover:underline"
          >
            {c.offerNumber}
          </Link>
        ) : (
          <span className="font-medium numeric">{c.offerNumber}</span>
        ),
    },
    { id: "title", header: t("subject"), card: "subtitle", cell: (c) => c.title },
    { id: "client", header: t("client"), cell: (c) => c.client },
    {
      id: "total",
      header: t("total"),
      align: "end",
      nowrap: true,
      cell: (c) => <MoneyText bani={c.totalGrossBani} />,
    },
    {
      id: "number",
      header: t("registerNumber"),
      nowrap: true,
      cell: (c) => c.registerNumber ?? "—",
    },
    ...(canSeeProjects
      ? [
          {
            id: "project",
            header: t("project"),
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
      cell: (c) => <DateText value={c.createdAt} />,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      cell: (c) => <StatusBadge domain="salesContract" status={c.status} />,
    },
    ...(canRegister && tab === "awaiting_registration"
      ? [
          {
            id: "actions",
            header: t("actions"),
            align: "end" as const,
            cell: (c: ContractRowView) => (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<Stamp />}
                onClick={() => setRegistering(c)}
              >
                {t("register")}
              </Button>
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
      />
      <Tabs
        panels={false}
        value={tab}
        onValueChange={(v) => router.push(`${pathname}?tab=${v}`)}
        items={CONTRACT_TABS.map((v) => ({ value: v, label: t(`tabs.${v}`), content: null }))}
      />
      <DataTable
        tableId={`sales-contracts-${tab}`}
        label={t(`tabs.${tab}`)}
        columns={columns}
        page={page}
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
          title={t("registerTitle", { number: registering.offerNumber })}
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
    </>
  );
}
