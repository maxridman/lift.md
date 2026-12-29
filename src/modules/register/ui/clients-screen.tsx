"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { Page } from "@/platform/pagination";
import {
  Alert,
  Badge,
  Button,
  DataTable,
  type DataTableColumn,
  FilterBar,
  PageHeader,
  PermissionGate,
  sortByLabel,
  Tabs,
  usePermissions,
  useTableUrlState,
  withFilter,
} from "@/ui";

import { type CompanyDetails, CompanyPicker, type SearchCompanies } from "./company-picker";
import { AgreementBadges } from "./agreement-badges";
import { PaperworkBadges, paperworkTone, usePaperworkFilter } from "./paperwork";
import { NewClientDrawer } from "./new-client-drawer";
import { clientTableDef } from "./table-defs";

/** Serializable client row handed from the server page. */
export interface ClientRowView {
  id: string;
  legalName: string;
  shortName: string | null;
  idno: string | null;
  archived: boolean;
  buildingCount: number;
  elevatorCount: number;
  /** Contract kinds that are not terminated; decides the Maintenance and Installation tabs. */
  agreementKinds: string[];
  /** Orange markers (ADR-101). */
  contractFileMissing: boolean;
  draftContract: boolean;
}

const TABS = ["all", "maintenance", "installation"] as const;
type ClientTab = (typeof TABS)[number];

export function ClientsScreen({
  page,
  companyLookup,
  truncated = false,
}: {
  page: Page<ClientRowView>;
  /** More clients matched than the table loads: ask to narrow the search. */
  truncated?: boolean;
  /** The state-register search for the New Client form; absent without companydir.read. */
  companyLookup?: { search: SearchCompanies; details: CompanyDetails };
}) {
  const t = useTranslations("register");
  const tn = useTranslations("nav");
  const permissions = usePermissions();
  const paperworkFilter = usePaperworkFilter();
  const [state, setState, pending] = useTableUrlState(clientTableDef);
  const [creating, setCreating] = useState(false);
  const tab: ClientTab = TABS.find((v) => v !== "all" && v === state.filters.agreement) ?? "all";

  const columns: DataTableColumn<ClientRowView>[] = [
    {
      id: "name",
      header: t("client.legalName"),
      card: "title",
      hideable: false,
      sortable: true,
      cell: (c) => (
        <span className="block max-w-96 truncate" title={c.legalName}>
          {c.legalName}
        </span>
      ),
    },
    {
      id: "shortName",
      header: t("client.shortName"),
      sortable: true,
      cell: (c) => c.shortName ?? "—",
    },
    {
      id: "idno",
      header: t("client.idno"),
      nowrap: true,
      sortable: true,
      card: "subtitle",
      cell: (c) => (c.idno ? <span className="numeric">{c.idno}</span> : "—"),
    },
    {
      id: "buildings",
      header: t("client.buildings"),
      align: "end",
      sortable: true,
      cell: (c) => <span className="numeric">{c.buildingCount}</span>,
    },
    {
      id: "elevators",
      header: t("client.elevators"),
      align: "end",
      sortable: true,
      cell: (c) => <span className="numeric">{c.elevatorCount}</span>,
    },
    {
      id: "agreement",
      header: t("agreement.label"),
      sortable: true,
      cell: (c) => <AgreementBadges kinds={c.agreementKinds} />,
    },
    {
      id: "paperwork",
      header: t("paperwork.label"),
      sortable: true,
      cell: (c) => <PaperworkBadges row={c} />,
    },
    {
      id: "archived",
      header: t("client.state"),
      card: "badge",
      sortable: true,
      cell: (c) =>
        c.archived ? (
          <Badge>{t("client.archived")}</Badge>
        ) : (
          <Badge tone="success">{t("client.current")}</Badge>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("clients.title")}
        description={t("clients.description")}
        breadcrumbs={[{ label: tn("groupRegister") }, { label: t("clients.title") }]}
        actions={
          <PermissionGate permissions={permissions} permission="register.client.write">
            <Button iconLeft={<Plus />} onClick={() => setCreating(true)} data-guide="clients.new">
              {t("clients.new")}
            </Button>
          </PermissionGate>
        }
      />
      <Tabs<ClientTab>
        panels={false}
        value={tab}
        onValueChange={(v) => setState(withFilter(state, "agreement", v === "all" ? undefined : v))}
        items={[
          { value: "all" as const, label: t("clients.tabs.all") },
          ...sortByLabel(
            (["maintenance", "installation"] as const).map((v) => ({
              value: v,
              label: t(`clients.tabs.${v}`),
            })),
          ),
        ].map((i) => ({ ...i, content: null }))}
      />
      {truncated ? <Alert tone="warning" title={t("tableTruncated")} className="mb-4" /> : null}
      <DataTable
        tableId="register-clients"
        label={t("clients.title")}
        columns={columns}
        page={page}
        getRowId={(c) => c.id}
        state={state}
        onStateChange={setState}
        status={pending ? "loading" : "ready"}
        rowHref={(c) => `/register/clients/${c.id}`}
        linkAs={Link}
        rowTone={paperworkTone}
        empty={{ title: t("clients.empty") }}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("clients.search")}
            filters={[
              {
                id: "archived",
                label: t("client.state"),
                kind: "boolean",
                trueLabel: t("client.archived"),
                falseLabel: t("client.current"),
              },
              paperworkFilter,
            ]}
          />
        }
      />
      {creating ? (
        <NewClientDrawer
          onOpenChange={setCreating}
          lead={
            companyLookup
              ? (filler) => (
                  <CompanyPicker
                    filler={filler}
                    search={companyLookup.search}
                    details={companyLookup.details}
                  />
                )
              : undefined
          }
        />
      ) : null}
    </>
  );
}
