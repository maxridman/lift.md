"use client";

import { UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import {
  Badge,
  DataTable,
  type SortableColumn,
  FilterBar,
  Icon,
  PageHeader,
  StatusBadge,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import type { CompanyOption } from "../service/company";
import { companySearchTableDef } from "./table-defs";

const rowId = (c: CompanyOption) => c.idno ?? `${c.name}|${c.registeredOn ?? ""}`;

/**
 * Company Search in the Clients section (register.read, companydir.read;
 * ADR-062, Max 2026-12-13): any company in the state register by name or
 * IDNO, with its status and whether it is already one of our clients. The
 * search runs on the server for `?q=`; a company with an IDNO opens its
 * register details. `limited`: the user's searches are over the rate limit,
 * so the page shows a wait message instead of results.
 */
export function CompanySearchScreen({
  q,
  hits,
  limited = false,
  canAdd = false,
}: {
  q: string;
  hits: CompanyOption[];
  limited?: boolean;
  /** The user holds register.client.write: rows that are not clients get "Add as Client". */
  canAdd?: boolean;
}) {
  const t = useTranslations("register.companySearch");
  const tc = useTranslations("register.client");
  const tn = useTranslations("nav");
  const [state, setState, pending] = useTableUrlState(companySearchTableDef);

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<CompanyOption>[] = [
    {
      id: "name",
      header: t("name"),
      card: "title",
      hideable: false,
      sortValue: (c) => c.name,
      cell: (c) =>
        c.idno ? (
          <Link
            href={`/register/companies/${c.idno}`}
            className="block max-w-120 truncate text-primary underline-offset-2 hover:underline"
            title={c.name}
          >
            {c.name}
          </Link>
        ) : (
          <span className="block max-w-120 truncate" title={c.name}>
            {c.name}
          </span>
        ),
    },
    {
      id: "idno",
      header: tc("idno"),
      nowrap: true,
      card: "subtitle",
      sortValue: (c) => c.idno,
      cell: (c) => <span className="numeric">{c.idno ?? "—"}</span>,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (c) => statusLabel("company", c.status as "active"),
      cell: (c) => <StatusBadge domain="company" status={c.status as "active"} size="sm" />,
    },
    {
      id: "client",
      header: t("client"),
      sortValue: (c) => c.existingClient?.legalName,
      cell: (c) =>
        c.existingClient ? (
          <Link
            href={`/register/clients/${c.existingClient.id}`}
            className="inline-flex items-center gap-2"
          >
            <Badge tone="info">{t("alreadyClient")}</Badge>
            <span className="max-w-60 truncate text-primary underline underline-offset-2">
              {c.existingClient.legalName}
            </span>
          </Link>
        ) : canAdd && c.idno ? (
          <Link
            data-guide="companies.add"
            href={`/register/companies/${c.idno}?add=1`}
            className="inline-flex items-center gap-1.5 text-primary underline underline-offset-2"
            aria-label={t("addNamedAsClient", { name: c.name })}
          >
            <Icon icon={UserPlus} />
            {t("addAsClient")}
          </Link>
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
        breadcrumbs={[
          { label: tn("groupRegister") },
          { label: tn("clients"), href: "/register/clients" },
          { label: t("title") },
        ]}
      />
      <DataTable
        tableId="register-company-search"
        label={t("title")}
        columns={columns}
        rows={hits}
        getRowId={rowId}
        state={state}
        onStateChange={setState}
        status={pending ? "loading" : "ready"}
        empty={
          limited
            ? { title: t("limited"), description: t("limitedHint") }
            : q
              ? { title: t("empty"), description: t("emptyHint") }
              : { title: t("start"), description: t("startHint") }
        }
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("placeholder")}
            filters={[]}
          />
        }
      />
    </>
  );
}
