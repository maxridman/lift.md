"use client";
import { Check, ClipboardCheck, PauseCircle, Package, Wrench, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DateText,
  FilterBar,
  KpiCard,
  MoneyText,
  PageHeader,
  StatusBadge,
  Tabs,
  usePermissions,
  useTableUrlState,
  useToast,
  type DataTableColumn,
} from "@/ui";
import { countQuery } from "../data-source";
import {
  elevators,
  idlePeriods,
  idleSpec,
  idleTableDef,
  partRequests,
  PREVIEW_TODAY,
  type PreviewIdlePeriod,
} from "../fixtures";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";
import { usePreviewQuery } from "../use-preview-query";

export { previewMarker };

export function ServicingScreen() {
  const t = useTranslations("preview.servicing");
  const ti = useTranslations("preview.idle");
  const tc = useTranslations("preview.common");
  const tst = useTranslations("status.idlePeriod");
  const permissions = usePermissions();
  const toast = useToast();
  const canConfirm = permissions.has("servicing.idle.confirm");
  const [state, setState] = useTableUrlState(idleTableDef, "idle");
  const { status, page, error, retry } = usePreviewQuery(idlePeriods, state, idleSpec);
  const [rejecting, setRejecting] = useState<PreviewIdlePeriod | null>(null);
  const [tab, setTab] = useState("idle");

  const idleNow = elevators.filter((e) => e.status === "idle").length;
  const awaiting = idlePeriods.filter((p) => p.status === "reported").length;
  const weekEnd = "2026-12-18";
  const due = elevators
    .filter((e) => e.status !== "decommissioned" && e.nextServiceAt <= weekEnd)
    .sort((a, b) => a.nextServiceAt.localeCompare(b.nextServiceAt));
  const overdue = due.filter((e) => e.nextServiceAt < PREVIEW_TODAY).length;
  const pendingParts = partRequests.filter((p) => p.status === "requested");

  const columns: DataTableColumn<PreviewIdlePeriod>[] = [
    {
      id: "elevator",
      nowrap: true,
      header: t("elevator"),
      sortable: true,
      card: "title",
      hideable: false,
      cell: (p) => (
        <Link
          href={screenHref(`elevators/${p.elevatorId}`)}
          className="font-medium numeric hover:text-primary hover:underline"
        >
          {p.elevatorCode}
        </Link>
      ),
    },
    {
      id: "address",
      header: t("addressClient"),
      card: "subtitle",
      cell: (p) => (
        <span className="flex flex-col">
          <span className="max-w-64 truncate">{p.address}</span>
          <span className="max-w-64 truncate text-secondary text-text-muted">{p.clientName}</span>
        </span>
      ),
    },
    {
      id: "from",
      header: t("period"),
      sortable: true,
      cell: (p) => (
        <span className="whitespace-nowrap">
          <DateText value={p.from} /> –{" "}
          {p.to ? <DateText value={p.to} /> : <span className="text-warning">{ti("ongoing")}</span>}
        </span>
      ),
    },
    { id: "reason", header: ti("reason"), cell: (p) => ti(`reasons.${p.reason}`) },
    { id: "reportedBy", header: t("reportedBy"), cell: (p) => p.reportedBy, defaultHidden: true },
    ...(permissions.has("billing.read")
      ? [
          {
            id: "impact",
            header: t("feeImpact"),
            sortable: true,
            align: "end" as const,
            cell: (p: PreviewIdlePeriod) => <MoneyText bani={p.feeImpactBani} />,
          },
        ]
      : []),
    {
      id: "status",
      nowrap: true,
      header: t("status"),
      sortable: true,
      card: "badge",
      cell: (p) => <StatusBadge domain="idlePeriod" status={p.status} />,
    },
    ...(canConfirm
      ? [
          {
            id: "actions",
            header: t("actions"),
            hideable: false,
            cell: (p: PreviewIdlePeriod) =>
              p.status === "reported" ? (
                <span className="flex gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    iconLeft={<Check />}
                    onClick={() =>
                      toast.add({
                        tone: "success",
                        title: t("confirmed", { code: p.elevatorCode }),
                      })
                    }
                  >
                    {t("confirm")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconLeft={<X />}
                    onClick={() => setRejecting(p)}
                  >
                    {t("reject")}
                  </Button>
                </span>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tc("operations") }, { label: t("title") }]}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          label={t("kpiIdleNow")}
          value={idleNow}
          icon={<PauseCircle />}
          hint={t("ofElevators", { n: elevators.length })}
        />
        <KpiCard
          label={t("kpiAwaiting")}
          value={awaiting}
          icon={<ClipboardCheck />}
          hint={t("awaitingHint")}
          delta={{ text: "+3", direction: "up", good: false }}
        />
        <KpiCard
          label={t("kpiDue")}
          value={due.length}
          icon={<Wrench />}
          hint={t("overdueCount", { n: overdue })}
        />
        <KpiCard
          label={t("kpiParts")}
          value={pendingParts.length}
          icon={<Package />}
          hint={t("partsHint")}
        />
      </div>

      <Tabs
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "idle",
            label: t("tabIdle"),
            count: awaiting,
            content: (
              <DataTable
                tableId="preview-idle"
                label={t("tabIdle")}
                columns={columns}
                page={page}
                getRowId={(p) => p.id}
                state={state}
                onStateChange={setState}
                status={status}
                error={error}
                onRetry={retry}
                summary={tc("totalRows", { count: countQuery(idlePeriods, state, idleSpec) })}
                bulkActions={[
                  {
                    id: "confirm",
                    label: t("confirmSelected"),
                    icon: <Check />,
                    permission: "servicing.idle.confirm",
                    onRun: (ids) =>
                      toast.add({
                        tone: "success",
                        title: t("confirmedMany", { count: ids.length }),
                      }),
                  },
                ]}
                toolbar={
                  <FilterBar
                    state={state}
                    onStateChange={setState}
                    searchPlaceholder={t("searchIdle")}
                    filters={[
                      {
                        id: "status",
                        label: t("status"),
                        kind: "multi",
                        options: (["reported", "confirmed", "rejected"] as const).map((s) => ({
                          value: s,
                          label: tst(s),
                        })),
                      },
                      {
                        id: "reason",
                        label: ti("reason"),
                        kind: "multi",
                        options: (
                          ["repair", "parts", "power", "client", "inspection"] as const
                        ).map((r) => ({ value: r, label: ti(`reasons.${r}`) })),
                      },
                    ]}
                  />
                }
              />
            ),
          },
          {
            value: "visits",
            label: t("tabVisits"),
            count: due.length,
            content: (
              <Card padding="none">
                <ul className="divide-y divide-border">
                  {due.slice(0, 15).map((e) => (
                    <li
                      key={e.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-card py-3"
                    >
                      <div className="flex min-w-0 flex-col">
                        <Link
                          href={screenHref(`elevators/${e.id}`)}
                          className="font-medium text-text numeric hover:text-primary hover:underline"
                        >
                          {e.code}
                        </Link>
                        <span className="truncate text-secondary text-text-muted">{`${e.address} · ${e.clientName}`}</span>
                      </div>
                      <div className="flex items-center gap-3 text-secondary">
                        <span className="text-text-muted">{e.technician}</span>
                        <span
                          className={
                            e.nextServiceAt < PREVIEW_TODAY
                              ? "font-medium text-danger"
                              : "text-text"
                          }
                        >
                          <DateText value={e.nextServiceAt} />
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ),
          },
          {
            value: "parts",
            label: t("tabParts"),
            count: pendingParts.length,
            content: (
              <Card padding="none">
                <ul className="divide-y divide-border">
                  {partRequests.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-card py-3"
                    >
                      <div className="flex min-w-0 flex-col">
                        <span className="text-body text-text">{`${p.part} × ${p.qty}`}</span>
                        <span className="text-secondary text-text-muted">
                          {p.elevatorCode} · {p.requestedBy} · <DateText value={p.requestedAt} />
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge domain="sparePart" status={p.status} />
                        {p.status === "requested" && permissions.has("servicing.parts.approve") ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => toast.add({ tone: "success", title: t("partApproved") })}
                          >
                            {t("approve")}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ),
          },
        ]}
      />

      <ConfirmDialog
        open={rejecting !== null}
        onOpenChange={(o) => !o && setRejecting(null)}
        title={t("rejectTitle", { code: rejecting?.elevatorCode ?? "" })}
        description={t("rejectDescription")}
        confirmLabel={t("reject")}
        tone="danger"
        requireReason
        onConfirm={() => {
          toast.add({
            tone: "info",
            title: t("rejected", { code: rejecting?.elevatorCode ?? "" }),
          });
        }}
      />
    </>
  );
}
