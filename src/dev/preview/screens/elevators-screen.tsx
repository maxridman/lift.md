"use client";
import { Download, Plus, QrCode } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import {
  Button,
  DataTable,
  DateText,
  FilterBar,
  MoneyText,
  PageHeader,
  PermissionGate,
  StatusBadge,
  usePermissions,
  useTableUrlState,
  useToast,
  type DataTableColumn,
} from "@/ui";
import { countQuery } from "../data-source";
import { elevators, elevatorSpec, elevatorTableDef, type PreviewElevator } from "../fixtures";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";
import { usePreviewQuery } from "../use-preview-query";

export { previewMarker };

export function useElevatorColumns(): DataTableColumn<PreviewElevator>[] {
  const t = useTranslations("preview.elevators");
  const tc = useTranslations("preview.common");
  const permissions = usePermissions();
  const showFee = permissions.has("billing.read");
  return [
    {
      id: "code",
      nowrap: true,
      header: t("code"),
      cell: (e) => e.code,
      sortable: true,
      card: "title",
      hideable: false,
      className: "numeric font-medium",
    },
    {
      id: "address",
      header: t("address"),
      sortable: true,
      card: "subtitle",
      cell: (e) => (
        <span className="flex flex-col">
          <span className="max-w-72 truncate">{`${e.address}, ${t("entrance", { n: e.entrance })}`}</span>
          <span className="text-secondary text-text-muted">{tc(`city.${e.city}`)}</span>
        </span>
      ),
    },
    {
      id: "client",
      header: t("client"),
      sortable: true,
      cell: (e) => (
        <span className="block max-w-64 truncate" title={e.clientName}>
          {e.clientName}
        </span>
      ),
    },
    {
      id: "model",
      nowrap: true,
      header: t("model"),
      cell: (e) => `${e.manufacturer} ${e.model}`,
      defaultHidden: false,
    },
    {
      id: "status",
      nowrap: true,
      header: t("status"),
      sortable: true,
      card: "badge",
      cell: (e) => <StatusBadge domain="elevator" status={e.status} />,
    },
    ...(showFee
      ? [
          {
            id: "fee",
            header: t("fee"),
            sortable: true,
            align: "end" as const,
            cell: (e: PreviewElevator) => <MoneyText bani={e.monthlyFeeBani} />,
          },
        ]
      : []),
    {
      id: "nextService",
      nowrap: true,
      header: t("nextService"),
      sortable: true,
      cell: (e) => <DateText value={e.nextServiceAt} />,
    },
    { id: "technician", header: t("technician"), cell: (e) => e.technician, defaultHidden: true },
    {
      id: "year",
      header: t("year"),
      sortable: true,
      align: "end",
      cell: (e) => e.year,
      defaultHidden: true,
    },
  ];
}

export function ElevatorsScreen() {
  const t = useTranslations("preview.elevators");
  const tc = useTranslations("preview.common");
  const ts = useTranslations("status.elevator");
  const toast = useToast();
  const [state, setState] = useTableUrlState(elevatorTableDef);
  const { status, page, error, retry } = usePreviewQuery(elevators, state, elevatorSpec);
  const columns = useElevatorColumns();
  const total = countQuery(elevators, state, elevatorSpec);

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description", { count: elevators.length })}
        breadcrumbs={[{ label: tc("register") }, { label: t("title") }]}
        actions={
          <>
            <Button variant="secondary" iconLeft={<Download />}>
              {tc("export")}
            </Button>
            <PermissionGate permissions={usePermissions()} permission="register.elevator.write">
              <Button iconLeft={<Plus />}>{t("new")}</Button>
            </PermissionGate>
          </>
        }
      />
      <DataTable
        tableId="preview-elevators"
        label={t("title")}
        columns={columns}
        page={page}
        getRowId={(e) => e.id}
        state={state}
        onStateChange={setState}
        status={status}
        error={error}
        onRetry={retry}
        rowHref={(e) => screenHref(`elevators/${e.id}`)}
        linkAs={Link}
        summary={tc("totalRows", { count: total })}
        bulkActions={[
          {
            id: "qr",
            label: t("printQr"),
            icon: <QrCode />,
            permission: "register.qr.manage",
            onRun: (ids) =>
              toast.add({ tone: "success", title: t("qrQueued", { count: ids.length }) }),
          },
          { id: "export", label: tc("exportSelected"), icon: <Download />, onRun: () => undefined },
        ]}
        empty={{ title: t("emptyTitle"), description: t("emptyDescription") }}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("search")}
            filters={[
              {
                id: "status",
                label: t("status"),
                kind: "multi",
                options: (["active", "idle", "decommissioned"] as const).map((s) => ({
                  value: s,
                  label: ts(s),
                })),
              },
              {
                id: "city",
                label: tc("cityLabel"),
                kind: "multi",
                options: (["chisinau", "balti"] as const).map((c) => ({
                  value: c,
                  label: tc(`city.${c}`),
                })),
              },
              {
                id: "manufacturer",
                label: t("manufacturer"),
                kind: "multi",
                options: ["OTIS", "KONE", "Schindler", "Mogilevliftmash", "Liftmontaj"].map(
                  (m) => ({ value: m, label: m }),
                ),
              },
              {
                id: "building",
                label: tc("buildingType"),
                kind: "single",
                options: (["residential", "commercial"] as const).map((b) => ({
                  value: b,
                  label: tc(`building.${b}`),
                })),
              },
            ]}
          />
        }
      />
    </>
  );
}
