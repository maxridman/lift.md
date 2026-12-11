"use client";
import {
  CalendarClock,
  CircleAlert,
  FileText,
  PauseCircle,
  Pencil,
  QrCode,
  Wrench,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import {
  Badge,
  Button,
  Card,
  DateText,
  DescriptionList,
  EmptyState,
  KpiCard,
  MoneyText,
  PageHeader,
  PermissionGate,
  StatusBadge,
  Tabs,
  Timeline,
  usePermissions,
} from "@/ui";
import { clients, elevators, idlePeriods, partRequests, visits } from "../fixtures";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";
import { EditElevatorDrawer } from "./edit-elevator-drawer";
import { ReportIdleDialog } from "./report-idle-dialog";

export { previewMarker };

export function ElevatorDetailScreen({ id }: { id: string }) {
  const t = useTranslations("preview.elevator");
  const te = useTranslations("preview.elevators");
  const tc = useTranslations("preview.common");
  const ti = useTranslations("preview.idle");
  const permissions = usePermissions();
  const [idleOpen, setIdleOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const elevator = elevators.find((e) => e.id === id) ?? elevators[0]!;
  const client = clients.find((c) => c.id === elevator.clientId)!;
  const history = visits.filter((v) => v.elevatorId === elevator.id);
  const idle = idlePeriods.filter((p) => p.elevatorId === elevator.id);
  const parts = partRequests.filter((p) => p.elevatorId === elevator.id);

  return (
    <>
      <PageHeader
        title={elevator.code}
        status={<StatusBadge domain="elevator" status={elevator.status} size="md" />}
        breadcrumbs={[
          { label: tc("register") },
          { label: te("title"), href: screenHref("elevators") },
          { label: elevator.code },
        ]}
        meta={
          <>
            <span>{`${elevator.address}, ${te("entrance", { n: elevator.entrance })} · ${tc(`city.${elevator.city}`)}`}</span>
            <Link
              href={screenHref(`clients/${client.id}`)}
              className="text-primary underline underline-offset-4"
            >
              {client.name}
            </Link>
          </>
        }
        actions={
          <>
            <PermissionGate permissions={permissions} permission="register.qr.manage">
              <Button variant="secondary" iconLeft={<QrCode />}>
                {t("qrLabel")}
              </Button>
            </PermissionGate>
            <PermissionGate permissions={permissions} permission="register.elevator.write">
              <Button variant="secondary" iconLeft={<Pencil />} onClick={() => setEditOpen(true)}>
                {tc("edit")}
              </Button>
            </PermissionGate>
            <PermissionGate permissions={permissions} permission="servicing.idle.write">
              <Button iconLeft={<PauseCircle />} onClick={() => setIdleOpen(true)}>
                {ti("report")}
              </Button>
            </PermissionGate>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {permissions.has("billing.read") ? (
          <KpiCard
            label={t("monthlyFee")}
            value={<MoneyText bani={elevator.monthlyFeeBani} />}
            hint={t(`building.${elevator.buildingType}`)}
          />
        ) : null}
        <KpiCard label={t("idleDays")} value={elevator.idleDaysThisMonth} hint={t("thisMonth")} />
        <KpiCard label={t("visits")} value={history.length} hint={t("last120")} />
        <KpiCard
          label={t("nextService")}
          value={<DateText value={elevator.nextServiceAt} />}
          hint={elevator.technician}
        />
      </div>

      <Tabs
        items={[
          {
            value: "overview",
            label: t("tabs.overview"),
            content: (
              <div className="grid gap-4 lg:grid-cols-3">
                <Card title={t("technical")} className="lg:col-span-2">
                  <DescriptionList
                    columns={3}
                    items={[
                      { label: t("manufacturer"), value: elevator.manufacturer },
                      { label: t("model"), value: elevator.model },
                      { label: t("year"), value: elevator.year },
                      { label: t("capacity"), value: t("kg", { n: elevator.capacityKg }) },
                      { label: t("stops"), value: elevator.stops },
                      { label: t("technician"), value: elevator.technician },
                      { label: t("buildingType"), value: t(`building.${elevator.buildingType}`) },
                      {
                        label: t("lastService"),
                        value: <DateText value={elevator.lastServiceAt} />,
                      },
                      { label: t("qr"), value: <Badge tone="success">{t("qrActive")}</Badge> },
                    ]}
                  />
                </Card>
                <Card title={t("contract")}>
                  <DescriptionList
                    columns={1}
                    items={[
                      { label: t("client"), value: client.name },
                      { label: t("contractNo"), value: client.contractNo },
                      { label: t("since"), value: <DateText value={client.contractFrom} /> },
                      { label: t("contact"), value: `${client.contactName}, ${client.phone}` },
                    ]}
                  />
                </Card>
              </div>
            ),
          },
          {
            value: "history",
            label: t("tabs.history"),
            count: history.length,
            content: (
              <Card>
                <Timeline
                  items={history.map((v) => ({
                    id: v.id,
                    at: <DateText value={v.at} format="datetime" />,
                    actor: v.technician,
                    kind: (
                      <Badge
                        tone={
                          v.kind === "emergency"
                            ? "danger"
                            : v.kind === "repair"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {t(`visit.${v.kind}`)}
                      </Badge>
                    ),
                    summary: v.note,
                    icon: v.kind === "emergency" ? <CircleAlert /> : <Wrench />,
                    tone:
                      v.kind === "emergency"
                        ? "danger"
                        : v.kind === "repair"
                          ? "warning"
                          : "neutral",
                  }))}
                />
              </Card>
            ),
          },
          {
            value: "idle",
            label: t("tabs.idle"),
            count: idle.length,
            content: idle.length ? (
              <Card padding="none">
                <ul className="divide-y divide-border">
                  {idle.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-card py-3"
                    >
                      <div className="flex flex-col">
                        <span className="text-body text-text">
                          <DateText value={p.from} /> –{" "}
                          {p.to ? <DateText value={p.to} /> : ti("ongoing")}
                        </span>
                        <span className="text-secondary text-text-muted">
                          {ti(`reasons.${p.reason}`)} · {p.reportedBy}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        {permissions.has("billing.read") ? (
                          <MoneyText bani={p.feeImpactBani} />
                        ) : null}
                        <StatusBadge domain="idlePeriod" status={p.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : (
              <Card>
                <EmptyState
                  icon={CalendarClock}
                  title={t("noIdle")}
                  description={t("noIdleHint")}
                />
              </Card>
            ),
          },
          {
            value: "parts",
            label: t("tabs.parts"),
            count: parts.length,
            content: parts.length ? (
              <Card padding="none">
                <ul className="divide-y divide-border">
                  {parts.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-card py-3"
                    >
                      <div className="flex flex-col">
                        <span className="text-body text-text">{`${p.part} × ${p.qty}`}</span>
                        <span className="text-secondary text-text-muted">
                          {p.requestedBy} · <DateText value={p.requestedAt} />
                        </span>
                      </div>
                      <StatusBadge domain="sparePart" status={p.status} />
                    </li>
                  ))}
                </ul>
              </Card>
            ) : (
              <Card>
                <EmptyState title={t("noParts")} />
              </Card>
            ),
          },
          {
            value: "files",
            label: t("tabs.files"),
            content: (
              <Card>
                <EmptyState icon={FileText} title={t("noFiles")} description={t("noFilesHint")} />
              </Card>
            ),
          },
        ]}
      />

      <ReportIdleDialog open={idleOpen} onOpenChange={setIdleOpen} elevatorCode={elevator.code} />
      <EditElevatorDrawer open={editOpen} onOpenChange={setEditOpen} elevator={elevator} />
    </>
  );
}
