"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import type { Page } from "@/platform/pagination";
import {
  Alert,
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

import { AgreementBadges } from "./agreement-badges";
import { PaperworkBadges, paperworkTone, usePaperworkFilter } from "./paperwork";
import { QrSheetActions } from "./qr-sheet-actions";
import { DISPATCHER_LINK_TYPES, LINK_UPS_STATES } from "../schemas";
import { elevatorTableDef } from "./table-defs";

/** Serializable elevator row handed from the server page (fee null when not visible). */
export interface ElevatorRowView {
  id: string;
  internalCode: string;
  serialNo: string | null;
  /** The dispatcher link and UPS (ADR-118); null while not known. */
  dispatcherLink: boolean | null;
  dispatcherLinkType: "gsm" | "phone_cable" | null;
  ups: boolean | null;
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
  /** Kinds of the contracts covering the lift today (servicing = maintenance). */
  agreementKinds: string[];
  /** Orange markers (ADR-101). */
  contractFileMissing: boolean;
  draftContract: boolean;
}

export function ElevatorsScreen({
  page,
  feesVisible,
  truncated = false,
  upsDueVisible = false,
}: {
  page: Page<ElevatorRowView>;
  feesVisible: boolean;
  /** More lifts matched than the table loads: ask to narrow the search. */
  truncated?: boolean;
  /** Offers the filter "discharge due" (servicing.read). */
  upsDueVisible?: boolean;
}) {
  const t = useTranslations("register");
  const tn = useTranslations("nav");
  const paperworkFilter = usePaperworkFilter();
  const [state, setState, pending] = useTableUrlState(elevatorTableDef);

  const yesNo = (value: boolean | null) =>
    value === null ? "—" : t(`elevator.linkUps.states.${value ? "yes" : "no"}`);

  const columns: DataTableColumn<ElevatorRowView>[] = [
    {
      id: "code",
      header: t("elevator.code"),
      card: "title",
      hideable: false,
      nowrap: true,
      sortable: true,
      cell: (e) => <span className="numeric">{e.internalCode}</span>,
    },
    {
      id: "address",
      header: t("elevator.address"),
      card: "subtitle",
      sortable: true,
      cell: (e) => (
        <span className="block max-w-80 truncate">
          {e.addressLine}
          {e.entrance ? `, ${e.entrance}` : ""}
        </span>
      ),
    },
    {
      id: "serialNo",
      header: t("elevator.serialNo"),
      nowrap: true,
      sortable: true,
      cell: (e) => (e.serialNo ? <span className="numeric">{e.serialNo}</span> : "—"),
    },
    {
      id: "locality",
      header: t("building.locality"),
      defaultHidden: true,
      sortable: true,
      cell: (e) => e.locality,
    },
    {
      id: "client",
      header: t("elevator.client"),
      sortable: true,
      cell: (e) => <span className="block max-w-64 truncate">{e.clientName}</span>,
    },
    {
      id: "kind",
      header: t("elevator.kind"),
      sortable: true,
      cell: (e) => t(`elevator.kinds.${e.kind}`),
    },
    {
      id: "type",
      header: t("building.type"),
      sortable: true,
      cell: (e) => (
        <Badge tone={e.buildingType === "commercial" ? "warning" : "neutral"}>
          {t(`building.types.${e.buildingType}`)}
        </Badge>
      ),
    },
    {
      id: "agreement",
      header: t("agreement.label"),
      sortable: true,
      cell: (e) => <AgreementBadges kinds={e.agreementKinds} />,
    },
    {
      id: "paperwork",
      header: t("paperwork.label"),
      sortable: true,
      cell: (e) => <PaperworkBadges row={e} />,
    },
    {
      id: "contract",
      header: t("elevator.contract"),
      nowrap: true,
      sortable: true,
      cell: (e) =>
        e.contractNumber ?? <span className="text-text-subtle">{t("elevator.noContract")}</span>,
    },
    {
      id: "dispatcher",
      header: t("elevator.linkUps.dispatcherLink"),
      defaultHidden: true,
      nowrap: true,
      sortable: true,
      cell: (e) =>
        e.dispatcherLinkType
          ? t(`elevator.linkUps.types.${e.dispatcherLinkType}`)
          : yesNo(e.dispatcherLink),
    },
    {
      id: "ups",
      header: t("elevator.linkUps.ups"),
      defaultHidden: true,
      nowrap: true,
      sortable: true,
      cell: (e) => yesNo(e.ups),
    },
    ...(feesVisible
      ? [
          {
            id: "fee",
            header: t("fee.monthly"),
            align: "end" as const,
            sortable: true,
            cell: (e: ElevatorRowView) =>
              e.monthlyFeeBani === null ? "—" : <MoneyText bani={e.monthlyFeeBani} />,
          },
        ]
      : []),
    {
      id: "status",
      header: t("elevator.status"),
      card: "badge",
      sortable: true,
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
      {truncated ? <Alert tone="warning" title={t("tableTruncated")} className="mb-4" /> : null}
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
        rowTone={paperworkTone}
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
              {
                id: "agreement",
                label: t("agreement.label"),
                kind: "single",
                options: sortByLabel(
                  (["maintenance", "installation"] as const).map((a) => ({
                    value: a,
                    label: t(`agreement.types.${a}`),
                  })),
                ),
              },
              {
                id: "equipment",
                label: t("equipment.label"),
                kind: "single",
                options: sortByLabel(
                  (["elevator", "travelator", "escalator", "other"] as const).map((k) => ({
                    value: k,
                    label: t(`equipment.types.${k}`),
                  })),
                ),
              },
              paperworkFilter,
              {
                id: "dispatcher",
                label: t("elevator.linkUps.dispatcherLink"),
                kind: "single",
                options: [
                  { value: "yes", label: t("elevator.linkUps.states.yes") },
                  ...DISPATCHER_LINK_TYPES.map((v) => ({
                    value: v,
                    label: t(`elevator.linkUps.types.${v}`),
                  })),
                  { value: "no", label: t("elevator.linkUps.states.no") },
                  { value: "unknown", label: t("elevator.linkUps.states.unknown") },
                ],
              },
              {
                id: "ups",
                label: t("elevator.linkUps.ups"),
                kind: "single",
                options: [
                  ...LINK_UPS_STATES.map((v) => ({
                    value: v,
                    label: t(`elevator.linkUps.states.${v}`),
                  })),
                  ...(upsDueVisible
                    ? [{ value: "due", label: t("elevator.linkUps.dueFilter") }]
                    : []),
                ],
              },
            ]}
          />
        }
      />
    </>
  );
}
