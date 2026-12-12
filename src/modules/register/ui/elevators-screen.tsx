"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import type { Page } from "@/platform/pagination";
import {
  Badge,
  DataTable,
  type DataTableColumn,
  FilterBar,
  MoneyText,
  PageHeader,
  sortByLabel,
  StatusBadge,
  useTableUrlState,
} from "@/ui";

import { QrSheetActions } from "./qr-sheet-actions";
import { elevatorTableDef } from "./table-defs";

/** Serializable elevator row handed from the server page (fee null when not visible). */
export interface ElevatorRowView {
  id: string;
  internalCode: string;
  kind: string;
  status: "active" | "decommissioned";
  entrance: string | null;
  addressLine: string;
  locality: string;
  buildingType: "residential" | "commercial";
  clientId: string;
  clientName: string;
  contractId: string | null;
  contractNumber: string | null;
  monthlyFeeBani: bigint | null;
}

export function ElevatorsScreen({
  page,
  feesVisible,
}: {
  page: Page<ElevatorRowView>;
  feesVisible: boolean;
}) {
  const t = useTranslations("register");
  const tn = useTranslations("nav");
  const [state, setState, pending] = useTableUrlState(elevatorTableDef);

  const columns: DataTableColumn<ElevatorRowView>[] = [
    {
      id: "code",
      header: t("elevator.code"),
      card: "title",
      hideable: false,
      nowrap: true,
      cell: (e) => <span className="numeric">{e.internalCode}</span>,
    },
    {
      id: "address",
      header: t("elevator.address"),
      card: "subtitle",
      cell: (e) => (
        <span className="block max-w-80 truncate">
          {e.addressLine}
          {e.entrance ? `, ${e.entrance}` : ""}
        </span>
      ),
    },
    {
      id: "locality",
      header: t("building.locality"),
      defaultHidden: true,
      cell: (e) => e.locality,
    },
    {
      id: "client",
      header: t("elevator.client"),
      cell: (e) => <span className="block max-w-64 truncate">{e.clientName}</span>,
    },
    { id: "kind", header: t("elevator.kind"), cell: (e) => t(`elevator.kinds.${e.kind}`) },
    {
      id: "type",
      header: t("building.type"),
      cell: (e) => (
        <Badge tone={e.buildingType === "commercial" ? "warning" : "neutral"}>
          {t(`building.types.${e.buildingType}`)}
        </Badge>
      ),
    },
    {
      id: "contract",
      header: t("elevator.contract"),
      nowrap: true,
      cell: (e) =>
        e.contractNumber ?? <span className="text-text-subtle">{t("elevator.noContract")}</span>,
    },
    ...(feesVisible
      ? [
          {
            id: "fee",
            header: t("fee.monthly"),
            align: "end" as const,
            cell: (e: ElevatorRowView) =>
              e.monthlyFeeBani === null ? "—" : <MoneyText bani={e.monthlyFeeBani} />,
          },
        ]
      : []),
    {
      id: "status",
      header: t("elevator.status"),
      card: "badge",
      cell: (e) => <StatusBadge domain="elevator" status={e.status} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("elevators.title")}
        description={t("elevators.description")}
        breadcrumbs={[{ label: tn("groupRegister") }, { label: t("elevators.title") }]}
        actions={<QrSheetActions />}
      />
      <DataTable
        tableId="register-elevators"
        label={t("elevators.title")}
        columns={columns}
        page={page}
        getRowId={(e) => e.id}
        state={state}
        onStateChange={setState}
        status={pending ? "loading" : "ready"}
        rowHref={(e) => `/register/elevators/${e.id}`}
        linkAs={Link}
        empty={{ title: t("elevators.empty"), description: t("elevators.emptyHint") }}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("elevators.search")}
            filters={[
              {
                id: "status",
                label: t("elevator.status"),
                kind: "single",
                options: sortByLabel(
                  (["active", "decommissioned"] as const).map((s) => ({
                    value: s,
                    label: t(`elevator.statuses.${s}`),
                  })),
                ),
              },
            ]}
          />
        }
      />
    </>
  );
}
