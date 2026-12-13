"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import type { Page } from "@/platform/pagination";
import {
  Badge,
  Button,
  DataTable,
  type DataTableColumn,
  FilterBar,
  PageHeader,
  PermissionGate,
  usePermissions,
  useTableUrlState,
  useToast,
  SchemaFormDrawer,
} from "@/ui";

import { createClientAction } from "../actions";
import { createClientFormSchema } from "../schemas";
import { clientDefaults, newClientFields } from "./client-fields";
import { type CompanyDetails, CompanyPicker, type SearchCompanies } from "./company-picker";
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
}

export function ClientsScreen({
  page,
  companyLookup,
}: {
  page: Page<ClientRowView>;
  /** The state-register search for the New Client form; absent without companydir.read. */
  companyLookup?: { search: SearchCompanies; details: CompanyDetails };
}) {
  const t = useTranslations("register");
  const tn = useTranslations("nav");
  const permissions = usePermissions();
  const router = useRouter();
  const toast = useToast();
  const [state, setState, pending] = useTableUrlState(clientTableDef);
  const [creating, setCreating] = useState(false);

  const columns: DataTableColumn<ClientRowView>[] = [
    {
      id: "name",
      header: t("client.legalName"),
      card: "title",
      hideable: false,
      cell: (c) => (
        <span className="block max-w-96 truncate" title={c.legalName}>
          {c.legalName}
        </span>
      ),
    },
    { id: "shortName", header: t("client.shortName"), cell: (c) => c.shortName ?? "—" },
    {
      id: "idno",
      header: t("client.idno"),
      nowrap: true,
      card: "subtitle",
      cell: (c) => (c.idno ? <span className="numeric">{c.idno}</span> : "—"),
    },
    {
      id: "buildings",
      header: t("client.buildings"),
      align: "end",
      cell: (c) => <span className="numeric">{c.buildingCount}</span>,
    },
    {
      id: "elevators",
      header: t("client.elevators"),
      align: "end",
      cell: (c) => <span className="numeric">{c.elevatorCount}</span>,
    },
    {
      id: "archived",
      header: t("client.state"),
      card: "badge",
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
            <Button iconLeft={<Plus />} onClick={() => setCreating(true)}>
              {t("clients.new")}
            </Button>
          </PermissionGate>
        }
      />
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
            ]}
          />
        }
      />
      {creating ? (
        <SchemaFormDrawer<{ id: string; warnings?: string[] }>
          open
          onOpenChange={setCreating}
          formId="create-client"
          title={t("clients.new")}
          schema={createClientFormSchema}
          defaults={clientDefaults({ administrator: "" })}
          fields={newClientFields(t)}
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
          action={createClientAction}
          success={t("client.created")}
          onDone={(v) => {
            if (v.warnings?.includes("idno_check_digit")) {
              toast.add({ tone: "warning", title: t("client.idnoWarning") });
            }
            router.push(`/register/clients/${v.id}`);
          }}
        />
      ) : null}
    </>
  );
}
